-- Shared (collaborative) profiles.
--
-- A shared profile is a space several users keep expenses and income in together,
-- e.g. a household. Every row still belongs to the user who logged it (user_id);
-- shared_profile_id says which shared profile, if any, it is also visible in.
--
--   shared_profile_id is null  → personal, only its owner sees it (unchanged)
--   shared_profile_id = P      → every member of P can see, edit and delete it
--
-- Users join by invite: by email (shown to that user in the app once they sign
-- in, new or existing account) or by a one-time link anyone can open.
--
-- Leaving a profile takes your entries back: they become personal again.
-- Safe to run more than once.

-- ── 1. Tables ───────────────────────────────────────────────────────────────

create table if not exists public.shared_profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.shared_profile_members (
  profile_id uuid not null references public.shared_profiles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (profile_id, user_id)
);
create index if not exists shared_profile_members_user_idx on public.shared_profile_members (user_id);

create table if not exists public.shared_profile_invites (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.shared_profiles(id) on delete cascade,
  -- null = link invite: whoever opens the link first may join.
  email text check (email is null or (email = lower(btrim(email)) and char_length(email) between 3 and 320)),
  -- Two v4 UUIDs: ~244 random bits, no extension needed.
  token text not null unique
    default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  invited_by uuid not null references auth.users(id) on delete cascade default auth.uid(),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days'
);
create index if not exists shared_profile_invites_profile_idx on public.shared_profile_invites (profile_id);
create index if not exists shared_profile_invites_email_idx
  on public.shared_profile_invites (email) where status = 'pending' and email is not null;
-- One open email invite per person per profile.
create unique index if not exists shared_profile_invites_one_pending_per_email
  on public.shared_profile_invites (profile_id, email) where status = 'pending' and email is not null;

-- ── 2. Entries can live in a shared profile ────────────────────────────────

alter table public.expenses
  add column if not exists shared_profile_id uuid references public.shared_profiles(id) on delete set null,
  -- Set on copies made by "import into shared profile", so importing twice can't duplicate.
  add column if not exists shared_copy_of uuid;
alter table public.income_entries
  add column if not exists shared_profile_id uuid references public.shared_profiles(id) on delete set null,
  add column if not exists shared_copy_of uuid;

create index if not exists expenses_shared_profile_date_idx
  on public.expenses (shared_profile_id, date desc) where shared_profile_id is not null;
create index if not exists income_entries_shared_profile_date_idx
  on public.income_entries (shared_profile_id, date desc) where shared_profile_id is not null;
create unique index if not exists expenses_shared_copy_key
  on public.expenses (shared_profile_id, shared_copy_of) where shared_copy_of is not null;
create unique index if not exists income_entries_shared_copy_key
  on public.income_entries (shared_profile_id, shared_copy_of) where shared_copy_of is not null;

-- ── 3. Membership helpers (SECURITY DEFINER so policies don't recurse) ─────

create or replace function public.my_shared_profile_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select profile_id from public.shared_profile_members where user_id = auth.uid()
$$;

create or replace function public.is_shared_profile_member(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shared_profile_members
    where profile_id = p_profile and user_id = auth.uid()
  )
$$;

create or replace function public.is_shared_profile_owner(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shared_profile_members
    where profile_id = p_profile and user_id = auth.uid() and role = 'owner'
  )
$$;

revoke all on function public.my_shared_profile_ids() from public, anon;
revoke all on function public.is_shared_profile_member(uuid) from public, anon;
revoke all on function public.is_shared_profile_owner(uuid) from public, anon;
grant execute on function public.my_shared_profile_ids() to authenticated;
grant execute on function public.is_shared_profile_member(uuid) to authenticated;
grant execute on function public.is_shared_profile_owner(uuid) to authenticated;

-- ── 4. RLS on the new tables ───────────────────────────────────────────────
-- Creating profiles, joining and inviting go through the functions below; the
-- tables only allow reading, renaming, removing members and cancelling invites.

alter table public.shared_profiles enable row level security;
alter table public.shared_profile_members enable row level security;
alter table public.shared_profile_invites enable row level security;

drop policy if exists "shared_profiles_member_select" on public.shared_profiles;
create policy "shared_profiles_member_select" on public.shared_profiles for select to authenticated
  using (id in (select public.my_shared_profile_ids()));

drop policy if exists "shared_profiles_owner_update" on public.shared_profiles;
create policy "shared_profiles_owner_update" on public.shared_profiles for update to authenticated
  using (public.is_shared_profile_owner(id)) with check (public.is_shared_profile_owner(id));

drop policy if exists "shared_profiles_owner_delete" on public.shared_profiles;
create policy "shared_profiles_owner_delete" on public.shared_profiles for delete to authenticated
  using (public.is_shared_profile_owner(id));

drop policy if exists "shared_profile_members_select" on public.shared_profile_members;
create policy "shared_profile_members_select" on public.shared_profile_members for select to authenticated
  using (profile_id in (select public.my_shared_profile_ids()));

-- Leave (your own row), or the owner removes someone.
drop policy if exists "shared_profile_members_delete" on public.shared_profile_members;
create policy "shared_profile_members_delete" on public.shared_profile_members for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_shared_profile_owner(profile_id));

drop policy if exists "shared_profile_invites_member_select" on public.shared_profile_invites;
create policy "shared_profile_invites_member_select" on public.shared_profile_invites for select to authenticated
  using (profile_id in (select public.my_shared_profile_ids()));

drop policy if exists "shared_profile_invites_member_delete" on public.shared_profile_invites;
create policy "shared_profile_invites_member_delete" on public.shared_profile_invites for delete to authenticated
  using (profile_id in (select public.my_shared_profile_ids()));

-- ── 5. RLS on expenses and income: own rows, plus rows in your profiles ────

drop policy if exists "expenses_user_own" on public.expenses;
drop policy if exists "expenses_select" on public.expenses;
drop policy if exists "expenses_insert" on public.expenses;
drop policy if exists "expenses_update" on public.expenses;
drop policy if exists "expenses_delete" on public.expenses;

create policy "expenses_select" on public.expenses for select to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "expenses_insert" on public.expenses for insert to authenticated
  with check (user_id = (select auth.uid())
              and (shared_profile_id is null or shared_profile_id in (select public.my_shared_profile_ids())));
create policy "expenses_update" on public.expenses for update to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()))
  with check ((user_id = (select auth.uid()) and shared_profile_id is null)
              or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "expenses_delete" on public.expenses for delete to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));

drop policy if exists "income_entries_user_own" on public.income_entries;
drop policy if exists "income_entries_select" on public.income_entries;
drop policy if exists "income_entries_insert" on public.income_entries;
drop policy if exists "income_entries_update" on public.income_entries;
drop policy if exists "income_entries_delete" on public.income_entries;

create policy "income_entries_select" on public.income_entries for select to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "income_entries_insert" on public.income_entries for insert to authenticated
  with check (user_id = (select auth.uid())
              and (shared_profile_id is null or shared_profile_id in (select public.my_shared_profile_ids())));
create policy "income_entries_update" on public.income_entries for update to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()))
  with check ((user_id = (select auth.uid()) and shared_profile_id is null)
              or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "income_entries_delete" on public.income_entries for delete to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));

-- Who logged an entry never changes, and only that person moves it between
-- spaces: another member may edit a shared entry but not take it out of the
-- profile (into their own personal list, or into a different profile).
create or replace function public.shared_entry_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Only app users are checked: the leave trigger and the FK's "on delete set
  -- null" run as the table owner and must be able to un-share rows.
  if current_user <> 'authenticated' then
    return new;
  end if;
  new.user_id := old.user_id;
  if new.shared_profile_id is distinct from old.shared_profile_id
     and old.user_id is distinct from auth.uid() then
    raise exception 'Only the person who logged this entry can move it out of the shared profile'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists expenses_shared_entry_guard on public.expenses;
create trigger expenses_shared_entry_guard
  before update on public.expenses
  for each row execute function public.shared_entry_guard();

drop trigger if exists income_entries_shared_entry_guard on public.income_entries;
create trigger income_entries_shared_entry_guard
  before update on public.income_entries
  for each row execute function public.shared_entry_guard();

-- ── 6. Receipts on shared expenses are viewable by members ─────────────────
-- (Uploading still goes to the uploader's own folder; the expenses check
-- constraint keeps receipt_path in the entry owner's folder.)

drop policy if exists "expense_receipts_select_shared" on storage.objects;
create policy "expense_receipts_select_shared"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'expense-receipts'
    and exists (
      select 1 from public.expenses e
      where e.receipt_path = name
        and e.shared_profile_id in (select public.my_shared_profile_ids())
    )
  );

-- ── 7. Leaving: entries go home, profile never left without an owner ───────

create or replace function public.shared_profile_member_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Whole profile being deleted: the FK sets shared_profile_id to null.
  if not exists (select 1 from public.shared_profiles where id = old.profile_id) then
    return old;
  end if;

  -- The leaver's entries become personal again. Skipped when the account
  -- itself is being deleted (its rows are cascading away anyway).
  if exists (select 1 from auth.users where id = old.user_id) then
    update public.expenses set shared_profile_id = null
      where user_id = old.user_id and shared_profile_id = old.profile_id;
    update public.income_entries set shared_profile_id = null
      where user_id = old.user_id and shared_profile_id = old.profile_id;
  end if;

  if not exists (select 1 from public.shared_profile_members where profile_id = old.profile_id) then
    delete from public.shared_profiles where id = old.profile_id;
  elsif not exists (select 1 from public.shared_profile_members
                    where profile_id = old.profile_id and role = 'owner') then
    update public.shared_profile_members set role = 'owner'
      where (profile_id, user_id) = (
        select profile_id, user_id from public.shared_profile_members
        where profile_id = old.profile_id
        order by joined_at, user_id
        limit 1
      );
  end if;
  return old;
end $$;

drop trigger if exists shared_profile_member_left on public.shared_profile_members;
create trigger shared_profile_member_left
  after delete on public.shared_profile_members
  for each row execute function public.shared_profile_member_left();

-- ── 8. Functions the app calls ─────────────────────────────────────────────

-- Create a profile with the caller as owner.
create or replace function public.create_shared_profile(p_name text)
returns public.shared_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  created public.shared_profiles;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.shared_profiles (name, created_by)
    values (btrim(coalesce(p_name, '')), uid)
    returning * into created;
  insert into public.shared_profile_members (profile_id, user_id, role)
    values (created.id, uid, 'owner');
  return created;
end $$;

-- Members of a profile you belong to, with email and display name.
create or replace function public.shared_profile_members_list(p_profile uuid)
returns table (user_id uuid, role text, email text, display_name text, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.role, u.email::text,
         coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), '') as display_name,
         m.joined_at
  from public.shared_profile_members m
  join auth.users u on u.id = m.user_id
  where m.profile_id = p_profile
    and public.is_shared_profile_member(p_profile)
  order by m.joined_at
$$;

-- Invite someone. With an email, that person sees it in the app (once they
-- sign up, if they're new). Without one, it's a single-use link.
create or replace function public.create_shared_invite(p_profile uuid, p_email text default null)
returns public.shared_profile_invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  clean_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  created public.shared_profile_invites;
begin
  if uid is null or not public.is_shared_profile_member(p_profile) then
    raise exception 'You are not a member of this shared profile' using errcode = '42501';
  end if;
  if clean_email is not null then
    if clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'Enter a valid email address' using errcode = '22023';
    end if;
    if exists (select 1 from public.shared_profile_members m join auth.users u on u.id = m.user_id
               where m.profile_id = p_profile and lower(u.email) = clean_email) then
      raise exception 'That person is already a member' using errcode = '23505';
    end if;
    -- Re-inviting the same email replaces the old invite (fresh expiry).
    delete from public.shared_profile_invites
      where profile_id = p_profile and email = clean_email and status = 'pending';
  end if;
  -- Keep the table from filling up: at most 20 open invites per profile.
  if (select count(*) from public.shared_profile_invites
      where profile_id = p_profile and status = 'pending' and expires_at > now()) >= 20 then
    raise exception 'Too many open invites. Cancel some first.' using errcode = '54000';
  end if;
  insert into public.shared_profile_invites (profile_id, email, invited_by)
    values (p_profile, clean_email, uid)
    returning * into created;
  return created;
end $$;

-- Open invites addressed to the caller's email.
create or replace function public.my_shared_invites()
returns table (id uuid, profile_id uuid, profile_name text, invited_by_email text,
               invited_by_name text, created_at timestamptz, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.profile_id, p.name, u.email::text,
         coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), ''),
         i.created_at, i.expires_at
  from public.shared_profile_invites i
  join public.shared_profiles p on p.id = i.profile_id
  join auth.users u on u.id = i.invited_by
  where i.status = 'pending'
    and i.expires_at > now()
    and i.email = lower((select email from auth.users where id = auth.uid()))
    and not public.is_shared_profile_member(i.profile_id)
  order by i.created_at desc
$$;

-- What an invite link leads to, so the app can ask before joining.
create or replace function public.preview_shared_invite(p_token text)
returns table (profile_id uuid, profile_name text, invited_by_email text, invited_by_name text,
               for_email text, already_member boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select i.profile_id, p.name, u.email::text,
         coalesce(nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), ''),
         i.email, public.is_shared_profile_member(i.profile_id)
  from public.shared_profile_invites i
  join public.shared_profiles p on p.id = i.profile_id
  join auth.users u on u.id = i.invited_by
  where i.token = p_token and i.status = 'pending' and i.expires_at > now()
$$;

-- Join by token (links) or id (in-app email invites). Returns the profile id.
create or replace function public.accept_shared_invite(p_token text default null, p_invite_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  my_email text := lower((select email from auth.users where id = auth.uid()));
  inv public.shared_profile_invites;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into inv from public.shared_profile_invites
    where ((p_token is not null and token = p_token) or (p_invite_id is not null and id = p_invite_id))
    for update;

  if inv.id is null or inv.status <> 'pending' or inv.expires_at <= now() then
    raise exception 'This invite has expired or was already used' using errcode = 'P0002';
  end if;
  -- An id alone only works for invites addressed to you; links need the token.
  if inv.email is null and p_token is null then
    raise exception 'This invite has expired or was already used' using errcode = 'P0002';
  end if;
  if inv.email is not null and inv.email is distinct from my_email then
    raise exception 'This invite was sent to a different email address' using errcode = '42501';
  end if;

  insert into public.shared_profile_members (profile_id, user_id, role)
    values (inv.profile_id, uid, 'member')
    on conflict do nothing;
  update public.shared_profile_invites
    set status = 'accepted', accepted_by = uid
    where id = inv.id;
  return inv.profile_id;
end $$;

create or replace function public.decline_shared_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.shared_profile_invites
    set status = 'declined'
    where id = p_invite_id
      and status = 'pending'
      and email = lower((select email from auth.users where id = auth.uid()));
end $$;

-- Bring your existing personal entries into a shared profile.
--   p_mode 'move': they leave your personal list and appear in the profile.
--                  Google Sheet rows are skipped (the next sync would take them back).
--   p_mode 'copy': they stay personal and a copy goes into the profile.
--                  Copying the same entry twice does nothing the second time.
-- p_kinds: any of 'expenses', 'income'. Dates are inclusive; null = no limit.
create or replace function public.import_into_shared_profile(
  p_profile uuid,
  p_mode text,
  p_kinds text[] default array['expenses', 'income'],
  p_from date default null,
  p_to date default null
)
returns table (expenses_count int, income_count int, skipped_sheet_count int)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n_exp int := 0;
  n_inc int := 0;
  n_skip int := 0;
begin
  if uid is null or not public.is_shared_profile_member(p_profile) then
    raise exception 'You are not a member of this shared profile' using errcode = '42501';
  end if;
  if p_mode not in ('move', 'copy') then
    raise exception 'p_mode must be move or copy' using errcode = '22023';
  end if;

  if 'expenses' = any(p_kinds) then
    if p_mode = 'move' then
      update public.expenses set shared_profile_id = p_profile
        where user_id = uid and shared_profile_id is null and source <> 'google_sheet'
          and (p_from is null or date >= p_from) and (p_to is null or date <= p_to);
      get diagnostics n_exp = row_count;
      select count(*) into n_skip from public.expenses
        where user_id = uid and shared_profile_id is null and source = 'google_sheet'
          and (p_from is null or date >= p_from) and (p_to is null or date <= p_to);
    else
      insert into public.expenses (user_id, date, category, description, amount, payment_method,
                                   source, receipt_path, receipt_name, shared_profile_id, shared_copy_of)
      select uid, e.date, e.category, e.description, e.amount, e.payment_method,
             'manual', e.receipt_path, e.receipt_name, p_profile, e.id
      from public.expenses e
      where e.user_id = uid and e.shared_profile_id is null
        and (p_from is null or e.date >= p_from) and (p_to is null or e.date <= p_to)
      on conflict do nothing;
      get diagnostics n_exp = row_count;
    end if;
  end if;

  if 'income' = any(p_kinds) then
    if p_mode = 'move' then
      update public.income_entries set shared_profile_id = p_profile
        where user_id = uid and shared_profile_id is null
          and (p_from is null or date >= p_from) and (p_to is null or date <= p_to);
      get diagnostics n_inc = row_count;
    else
      insert into public.income_entries (user_id, date, source, description, amount, payment_method,
                                         shared_profile_id, shared_copy_of)
      select uid, i.date, i.source, i.description, i.amount, i.payment_method, p_profile, i.id
      from public.income_entries i
      where i.user_id = uid and i.shared_profile_id is null
        and (p_from is null or i.date >= p_from) and (p_to is null or i.date <= p_to)
      on conflict do nothing;
      get diagnostics n_inc = row_count;
    end if;
  end if;

  return query select n_exp, n_inc, n_skip;
end $$;

revoke all on function public.create_shared_profile(text) from public, anon;
revoke all on function public.shared_profile_members_list(uuid) from public, anon;
revoke all on function public.create_shared_invite(uuid, text) from public, anon;
revoke all on function public.my_shared_invites() from public, anon;
revoke all on function public.preview_shared_invite(text) from public, anon;
revoke all on function public.accept_shared_invite(text, uuid) from public, anon;
revoke all on function public.decline_shared_invite(uuid) from public, anon;
revoke all on function public.import_into_shared_profile(uuid, text, text[], date, date) from public, anon;
revoke all on function public.shared_profile_member_left() from public, anon, authenticated;
grant execute on function public.create_shared_profile(text) to authenticated;
grant execute on function public.shared_profile_members_list(uuid) to authenticated;
grant execute on function public.create_shared_invite(uuid, text) to authenticated;
grant execute on function public.my_shared_invites() to authenticated;
grant execute on function public.preview_shared_invite(text) to authenticated;
grant execute on function public.accept_shared_invite(text, uuid) to authenticated;
grant execute on function public.decline_shared_invite(uuid) to authenticated;
grant execute on function public.import_into_shared_profile(uuid, text, text[], date, date) to authenticated;

notify pgrst, 'reload schema';
