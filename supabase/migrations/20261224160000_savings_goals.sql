-- Savings goals with contributions: "School fees UGX 2,000,000 by January".
-- A goal is personal or lives in a shared profile (a joint goal); everyone who can
-- see it can add money to it. Progress is the sum of its contributions
-- (withdrawals are negative contributions). Safe to run more than once.

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  shared_profile_id uuid references public.shared_profiles(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  target numeric not null check (target > 0),
  target_date date,
  color text not null default '#3dbe7a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists savings_goals_user_idx on public.savings_goals (user_id);
create index if not exists savings_goals_shared_idx
  on public.savings_goals (shared_profile_id) where shared_profile_id is not null;

create table if not exists public.savings_contributions (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.savings_goals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  amount numeric not null check (amount <> 0),
  date date not null default current_date,
  note text not null default '' check (char_length(note) <= 300),
  -- Set when the contribution was also logged as an expense (savings budget line).
  expense_id uuid references public.expenses(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists savings_contributions_goal_idx on public.savings_contributions (goal_id, date desc);

drop trigger if exists savings_goals_set_updated_at on public.savings_goals;
create trigger savings_goals_set_updated_at
  before update on public.savings_goals
  for each row execute function public.set_updated_at();

-- Only the creator moves a goal in or out of a shared profile; the creator never changes.
create or replace function public.savings_goals_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  new.user_id := old.user_id;
  if new.shared_profile_id is distinct from old.shared_profile_id and old.user_id <> auth.uid() then
    raise exception 'Only the person who created this goal can move it' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists savings_goals_guard on public.savings_goals;
create trigger savings_goals_guard
  before update on public.savings_goals
  for each row execute function public.savings_goals_guard();

alter table public.savings_goals enable row level security;
alter table public.savings_contributions enable row level security;

drop policy if exists "savings_goals_select" on public.savings_goals;
drop policy if exists "savings_goals_insert" on public.savings_goals;
drop policy if exists "savings_goals_update" on public.savings_goals;
drop policy if exists "savings_goals_delete" on public.savings_goals;

create policy "savings_goals_select" on public.savings_goals for select to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "savings_goals_insert" on public.savings_goals for insert to authenticated
  with check (user_id = (select auth.uid())
              and (shared_profile_id is null or shared_profile_id in (select public.my_shared_profile_ids())));
create policy "savings_goals_update" on public.savings_goals for update to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()))
  with check ((user_id = (select auth.uid()) and shared_profile_id is null)
              or shared_profile_id in (select public.my_shared_profile_ids()));
-- Deleting a goal deletes everyone's contributions to it, so only its creator can.
create policy "savings_goals_delete" on public.savings_goals for delete to authenticated
  using (user_id = (select auth.uid()));

-- Contributions follow their goal: if you can see the goal, you can see and add to it.
drop policy if exists "savings_contributions_select" on public.savings_contributions;
drop policy if exists "savings_contributions_insert" on public.savings_contributions;
drop policy if exists "savings_contributions_delete" on public.savings_contributions;

create policy "savings_contributions_select" on public.savings_contributions for select to authenticated
  using (exists (select 1 from public.savings_goals g where g.id = goal_id));
create policy "savings_contributions_insert" on public.savings_contributions for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.savings_goals g where g.id = goal_id));
-- Remove your own contributions; a goal's creator can remove any on it.
create policy "savings_contributions_delete" on public.savings_contributions for delete to authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.savings_goals g where g.id = goal_id and g.user_id = (select auth.uid())));

-- A shared goal belongs to the household: when its creator leaves, it stays in
-- the profile and passes to the profile's owner, so the leaver stops seeing it.
-- (Runs after shared_profile_member_left, which has already promoted a new owner.)
-- If nobody is left, the profile is deleted and the goal becomes the creator's own.
create or replace function public.shared_profile_member_left_goals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  heir uuid;
begin
  select user_id into heir from public.shared_profile_members
    where profile_id = old.profile_id
    order by (role = 'owner') desc, joined_at
    limit 1;
  if heir is not null then
    update public.savings_goals set user_id = heir
      where user_id = old.user_id and shared_profile_id = old.profile_id;
  end if;
  return old;
end $$;
revoke all on function public.shared_profile_member_left_goals() from public, anon, authenticated;

drop trigger if exists shared_profile_member_left_goals on public.shared_profile_members;
create trigger shared_profile_member_left_goals
  after delete on public.shared_profile_members
  for each row execute function public.shared_profile_member_left_goals();

notify pgrst, 'reload schema';
