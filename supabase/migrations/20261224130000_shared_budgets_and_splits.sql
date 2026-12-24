-- Shared profiles, part 2: a shared budget, splitting expenses, settling up,
-- and live updates. Needs 20261224120000_shared_profiles.sql. Safe to run more than once.

-- ── 1. Shared budget ───────────────────────────────────────────────────────
-- Same shape as app_settings.budget: [{category, amount, type, color}].
-- Empty = the shared profile uses each member's own budget lines.

alter table public.shared_profiles
  add column if not exists budget jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shared_profiles_budget_shape') then
    alter table public.shared_profiles add constraint shared_profiles_budget_shape
      check (jsonb_typeof(budget) = 'array' and jsonb_array_length(budget) <= 100);
  end if;
end $$;

-- Any member can edit the budget; only the owner renames.
drop policy if exists "shared_profiles_owner_update" on public.shared_profiles;
drop policy if exists "shared_profiles_member_update" on public.shared_profiles;
create policy "shared_profiles_member_update" on public.shared_profiles for update to authenticated
  using (id in (select public.my_shared_profile_ids()))
  with check (id in (select public.my_shared_profile_ids()));

create or replace function public.shared_profile_rename_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.name is distinct from old.name and current_user = 'authenticated'
     and not public.is_shared_profile_owner(old.id) then
    raise exception 'Only the owner can rename this shared profile' using errcode = '42501';
  end if;
  new.created_by := old.created_by;
  return new;
end $$;

drop trigger if exists shared_profile_rename_guard on public.shared_profiles;
create trigger shared_profile_rename_guard
  before update on public.shared_profiles
  for each row execute function public.shared_profile_rename_guard();

-- ── 2. Who paid, and how an expense is split ───────────────────────────────
--   paid_by: the member who paid (null = whoever logged it).
--   split:   {"mode":"equal","members":[uid,…]}   shared equally by those members
--            {"mode":"custom","shares":{uid: amount,…}}   amounts must add up to the expense
--            {"mode":"none"}   the payer covers it; it's in the profile for tracking only
-- An equal split records who was a member at the time, so someone joining later
-- doesn't start owing for older expenses.

alter table public.expenses
  add column if not exists paid_by uuid references auth.users(id) on delete set null,
  add column if not exists split jsonb;

create or replace function public.is_user_in_shared_profile(p_profile uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shared_profile_members where profile_id = p_profile and user_id = p_user
  )
$$;
revoke all on function public.is_user_in_shared_profile(uuid, uuid) from public, anon;
grant execute on function public.is_user_in_shared_profile(uuid, uuid) to authenticated;

create or replace function public.expenses_split_normalize()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  mode text;
  share_total numeric;
  bad_key text;
begin
  -- Personal entries have no payer or split.
  if new.shared_profile_id is null then
    new.paid_by := null;
    new.split := null;
    return new;
  end if;

  if new.paid_by is not null and new.paid_by <> new.user_id
     and not public.is_user_in_shared_profile(new.shared_profile_id, new.paid_by) then
    raise exception 'Whoever paid must be a member of the shared profile' using errcode = '23514';
  end if;

  mode := coalesce(new.split ->> 'mode', 'equal');
  if mode not in ('equal', 'custom', 'none') then
    raise exception 'Unknown split mode %', mode using errcode = '23514';
  end if;

  if mode = 'equal' then
    -- Keep the recorded members unless the entry just moved into this profile.
    -- (Nested IFs: OLD must not be read on INSERT.)
    if tg_op = 'UPDATE' then
      if old.shared_profile_id is not distinct from new.shared_profile_id
         and jsonb_typeof(new.split -> 'members') = 'array'
         and jsonb_array_length(new.split -> 'members') > 0 then
        return new;
      end if;
    end if;
    new.split := jsonb_build_object(
      'mode', 'equal',
      'members', coalesce((select jsonb_agg(m.user_id order by m.joined_at)
                           from public.shared_profile_members m
                           where m.profile_id = new.shared_profile_id), '[]'::jsonb));
  elsif mode = 'custom' then
    if jsonb_typeof(new.split -> 'shares') is distinct from 'object' then
      raise exception 'A custom split needs shares' using errcode = '23514';
    end if;
    select k into bad_key from jsonb_object_keys(new.split -> 'shares') k
      where k !~ '^[0-9a-f-]{36}$' or not public.is_user_in_shared_profile(new.shared_profile_id, k::uuid)
      limit 1;
    if bad_key is not null then
      raise exception 'Shares can only go to members of the shared profile' using errcode = '23514';
    end if;
    select coalesce(sum(v::numeric), 0) into share_total from jsonb_each_text(new.split -> 'shares') s(k, v);
    if abs(share_total - new.amount) > 1 then
      raise exception 'The shares add up to %, not %', share_total, new.amount using errcode = '23514';
    end if;
    new.split := jsonb_build_object('mode', 'custom', 'shares', new.split -> 'shares');
  else
    new.split := '{"mode":"none"}'::jsonb;
  end if;
  return new;
end $$;

drop trigger if exists expenses_split_normalize on public.expenses;
create trigger expenses_split_normalize
  before insert or update of shared_profile_id, split, paid_by, amount on public.expenses
  for each row execute function public.expenses_split_normalize();

-- Shared expenses from before this migration: split equally among today's members.
-- (Assigning split fires the trigger above, which fills in the member list.)
update public.expenses e
  set split = null
  where e.shared_profile_id is not null and e.split is null;

-- ── 3. Settling up ─────────────────────────────────────────────────────────

create table if not exists public.shared_settlements (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.shared_profiles(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  amount numeric not null check (amount > 0),
  date date not null default current_date,
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid not null references auth.users(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create index if not exists shared_settlements_profile_idx on public.shared_settlements (profile_id, date desc);

alter table public.shared_settlements enable row level security;

drop policy if exists "shared_settlements_member_select" on public.shared_settlements;
create policy "shared_settlements_member_select" on public.shared_settlements for select to authenticated
  using (profile_id in (select public.my_shared_profile_ids()));

drop policy if exists "shared_settlements_member_insert" on public.shared_settlements;
create policy "shared_settlements_member_insert" on public.shared_settlements for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and profile_id in (select public.my_shared_profile_ids())
    and public.is_user_in_shared_profile(profile_id, from_user)
    and public.is_user_in_shared_profile(profile_id, to_user)
  );

-- Undo a payment you recorded or that involves you.
drop policy if exists "shared_settlements_delete" on public.shared_settlements;
create policy "shared_settlements_delete" on public.shared_settlements for delete to authenticated
  using (
    profile_id in (select public.my_shared_profile_ids())
    and (select auth.uid()) in (created_by, from_user, to_user)
  );

-- Everyone's position in a profile. net > 0: the others owe them; net < 0: they owe.
create or replace function public.shared_profile_balances(p_profile uuid)
returns table (user_id uuid, paid numeric, share numeric, sent numeric, received numeric, net numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with ex as (
    select e.amount, coalesce(e.paid_by, e.user_id) as payer, e.split
    from public.expenses e
    where e.shared_profile_id = p_profile
      -- Only splits that put the cost on someone: "none" and empty splits don't move money.
      and ((e.split ->> 'mode' = 'equal' and jsonb_typeof(e.split -> 'members') = 'array'
            and jsonb_array_length(e.split -> 'members') > 0)
           or e.split ->> 'mode' = 'custom')
  ),
  paid as (
    select payer as uid, sum(amount) as amt from ex group by payer
  ),
  shares as (
    select (m #>> '{}')::uuid as uid, ex.amount / jsonb_array_length(ex.split -> 'members') as amt
    from ex cross join lateral jsonb_array_elements(ex.split -> 'members') m
    where ex.split ->> 'mode' = 'equal' and jsonb_array_length(ex.split -> 'members') > 0
    union all
    select s.k::uuid, s.v::numeric
    from ex cross join lateral jsonb_each_text(ex.split -> 'shares') s(k, v)
    where ex.split ->> 'mode' = 'custom'
  ),
  owed as (select uid, sum(amt) as amt from shares group by uid),
  sent as (select from_user as uid, sum(amount) as amt from public.shared_settlements
           where profile_id = p_profile group by from_user),
  recv as (select to_user as uid, sum(amount) as amt from public.shared_settlements
           where profile_id = p_profile group by to_user),
  everyone as (
    select uid from paid union select uid from owed union select uid from sent union select uid from recv
    union select m.user_id from public.shared_profile_members m where m.profile_id = p_profile
  )
  select e.uid,
         round(coalesce(p.amt, 0), 2), round(coalesce(o.amt, 0), 2),
         round(coalesce(s.amt, 0), 2), round(coalesce(r.amt, 0), 2),
         round(coalesce(p.amt, 0) - coalesce(o.amt, 0) + coalesce(s.amt, 0) - coalesce(r.amt, 0), 2)
  from everyone e
  left join paid p on p.uid = e.uid
  left join owed o on o.uid = e.uid
  left join sent s on s.uid = e.uid
  left join recv r on r.uid = e.uid
  where public.is_shared_profile_member(p_profile)
$$;
revoke all on function public.shared_profile_balances(uuid) from public, anon;
grant execute on function public.shared_profile_balances(uuid) to authenticated;

-- Names for everyone in a balance, including people who have since left.
create or replace function public.shared_profile_people(p_profile uuid, p_users uuid[])
returns table (user_id uuid, email text, display_name text, is_member boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text,
         coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), ''),
         public.is_user_in_shared_profile(p_profile, u.id)
  from auth.users u
  where u.id = any(p_users)
    and public.is_shared_profile_member(p_profile)
    and (public.is_user_in_shared_profile(p_profile, u.id)
         or exists (select 1 from public.expenses e where e.shared_profile_id = p_profile
                    and (e.paid_by = u.id or e.split -> 'members' ? u.id::text or e.split -> 'shares' ? u.id::text))
         or exists (select 1 from public.shared_settlements s where s.profile_id = p_profile
                    and u.id in (s.from_user, s.to_user)))
$$;
revoke all on function public.shared_profile_people(uuid, uuid[]) from public, anon;
grant execute on function public.shared_profile_people(uuid, uuid[]) to authenticated;

-- ── 4. Live updates (Supabase Realtime; RLS decides who receives what) ─────

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['expenses', 'income_entries', 'shared_settlements'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ── 5. Invite emails (send-invite-email edge function) ────────────────────
-- When the invite was last emailed, so it can't be resent in a loop.

alter table public.shared_profile_invites
  add column if not exists emailed_at timestamptz;

notify pgrst, 'reload schema';
