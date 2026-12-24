-- Recurring bills and income: rent, school fees, Yaka, DStv, data bundles, salary…
-- Each item has a schedule. When it's due you mark it paid (logging the expense or
-- income) or skip it; with auto_log on, the app logs it for you on the due date.
-- Items can be personal or live in a shared profile, like expenses.
-- Safe to run more than once.

create table if not exists public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  shared_profile_id uuid references public.shared_profiles(id) on delete set null,
  kind text not null default 'expense' check (kind in ('expense', 'income')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  -- Expense category, or income source.
  category text not null check (char_length(btrim(category)) between 1 and 100),
  amount numeric not null check (amount > 0),
  payment_method text not null default '' check (char_length(payment_method) <= 100),
  frequency text not null default 'monthly' check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  -- Due dates are anchor_date + period_index × frequency, so "the 31st" stays the
  -- last day of short months instead of drifting to the 28th.
  anchor_date date not null,
  period_index int not null default 0 check (period_index >= 0),
  next_due date not null,
  auto_log boolean not null default false,
  remind_days_before int not null default 3 check (remind_days_before between 0 and 30),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists recurring_items_user_idx on public.recurring_items (user_id, next_due);
create index if not exists recurring_items_shared_idx
  on public.recurring_items (shared_profile_id, next_due) where shared_profile_id is not null;

alter table public.expenses
  add column if not exists recurring_id uuid references public.recurring_items(id) on delete set null;
alter table public.income_entries
  add column if not exists recurring_id uuid references public.recurring_items(id) on delete set null;

-- ── Due dates ──────────────────────────────────────────────────────────────

create or replace function public.recurring_due_date(p_anchor date, p_frequency text, p_index int)
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_anchor + case p_frequency
    when 'weekly' then make_interval(weeks => p_index)
    when 'monthly' then make_interval(months => p_index)
    when 'quarterly' then make_interval(months => 3 * p_index)
    else make_interval(years => p_index)
  end)::date
$$;

create or replace function public.recurring_items_set_due()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Nested IFs: OLD must not be read on INSERT (boolean operators don't short-circuit reliably).
  if tg_op = 'UPDATE' then
    if current_user = 'authenticated' then
      new.user_id := old.user_id;
      -- Like entries: only the creator moves an item in or out of a shared profile.
      if new.shared_profile_id is distinct from old.shared_profile_id and old.user_id <> auth.uid() then
        raise exception 'Only the person who added this can move it' using errcode = '42501';
      end if;
    end if;
    -- A new schedule (anchor or frequency changed) starts counting again, unless the
    -- caller set the count itself.
    if (new.anchor_date is distinct from old.anchor_date or new.frequency is distinct from old.frequency)
       and new.period_index = old.period_index then
      new.period_index := 0;
    end if;
  end if;
  new.next_due := public.recurring_due_date(new.anchor_date, new.frequency, new.period_index);
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists recurring_items_set_due on public.recurring_items;
create trigger recurring_items_set_due
  before insert or update on public.recurring_items
  for each row execute function public.recurring_items_set_due();

-- ── RLS: same rules as expenses ────────────────────────────────────────────

alter table public.recurring_items enable row level security;

drop policy if exists "recurring_items_select" on public.recurring_items;
drop policy if exists "recurring_items_insert" on public.recurring_items;
drop policy if exists "recurring_items_update" on public.recurring_items;
drop policy if exists "recurring_items_delete" on public.recurring_items;

create policy "recurring_items_select" on public.recurring_items for select to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "recurring_items_insert" on public.recurring_items for insert to authenticated
  with check (user_id = (select auth.uid())
              and (shared_profile_id is null or shared_profile_id in (select public.my_shared_profile_ids())));
create policy "recurring_items_update" on public.recurring_items for update to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()))
  with check ((user_id = (select auth.uid()) and shared_profile_id is null)
              or shared_profile_id in (select public.my_shared_profile_ids()));
create policy "recurring_items_delete" on public.recurring_items for delete to authenticated
  using (user_id = (select auth.uid())
         or shared_profile_id in (select public.my_shared_profile_ids()));

-- Leaving a shared profile takes your recurring items back too.
create or replace function public.shared_profile_member_left_recurring()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users where id = old.user_id) then
    update public.recurring_items set shared_profile_id = null
      where user_id = old.user_id and shared_profile_id = old.profile_id;
  end if;
  return old;
end $$;
revoke all on function public.shared_profile_member_left_recurring() from public, anon, authenticated;

drop trigger if exists shared_profile_member_left_recurring on public.shared_profile_members;
create trigger shared_profile_member_left_recurring
  after delete on public.shared_profile_members
  for each row execute function public.shared_profile_member_left_recurring();

-- ── Logging and skipping ───────────────────────────────────────────────────

-- Log the item's current due occurrence (as an expense or income entry) and move
-- to the next one. p_amount overrides this time's amount (e.g. a bigger Yaka bill).
create or replace function public.log_recurring_item(p_id uuid, p_amount numeric default null, p_date date default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item public.recurring_items;
  entry_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- Lock the item so two devices can't log the same occurrence twice.
  select * into item from public.recurring_items where id = p_id for update;
  if item.id is null then
    raise exception 'Recurring item not found' using errcode = 'P0002';
  end if;

  if item.kind = 'expense' then
    insert into public.expenses (date, category, description, amount, payment_method, source,
                                 shared_profile_id, recurring_id)
      values (coalesce(p_date, item.next_due), item.category, item.name, coalesce(p_amount, item.amount),
              coalesce(nullif(item.payment_method, ''), 'Card'), 'manual', item.shared_profile_id, item.id)
      returning id into entry_id;
  else
    insert into public.income_entries (date, source, description, amount, payment_method,
                                       shared_profile_id, recurring_id)
      values (coalesce(p_date, item.next_due), item.category, item.name, coalesce(p_amount, item.amount),
              coalesce(nullif(item.payment_method, ''), 'Bank transfer'), item.shared_profile_id, item.id)
      returning id into entry_id;
  end if;

  update public.recurring_items set period_index = period_index + 1 where id = item.id;
  return entry_id;
end $$;

create or replace function public.skip_recurring_item(p_id uuid)
returns date
language sql
security invoker
set search_path = ''
as $$
  update public.recurring_items set period_index = period_index + 1 where id = p_id
  returning next_due
$$;

-- Log every auto_log item of yours that has come due (catching up at most a year
-- of missed occurrences). Only the item's creator auto-logs it, so two members of a
-- shared profile never both log the same bill. Returns how many entries were made.
create or replace function public.process_due_recurring()
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  item record;
  made int := 0;
  rounds int;
begin
  if uid is null then
    return 0;
  end if;
  for item in
    select id from public.recurring_items
    where user_id = uid and active and auto_log and next_due <= current_date
    for update skip locked
  loop
    rounds := 0;
    while rounds < 60 and (select next_due from public.recurring_items where id = item.id) <= current_date loop
      perform public.log_recurring_item(item.id);
      made := made + 1;
      rounds := rounds + 1;
    end loop;
  end loop;
  return made;
end $$;

revoke all on function public.log_recurring_item(uuid, numeric, date) from public, anon;
revoke all on function public.skip_recurring_item(uuid) from public, anon;
revoke all on function public.process_due_recurring() from public, anon;
grant execute on function public.log_recurring_item(uuid, numeric, date) to authenticated;
grant execute on function public.skip_recurring_item(uuid) to authenticated;
grant execute on function public.process_due_recurring() to authenticated;

notify pgrst, 'reload schema';
