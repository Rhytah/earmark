-- Data integrity hardening for multi-user use.
-- Safe to run more than once.

-- ── 1. Ownerless rows ───────────────────────────────────────────────────────
-- Rows created before multi-user auth have user_id = null. They belonged to the
-- original single-user install, so they go to the oldest account. If there are
-- no accounts yet they are deleted (nobody could ever see them).

do $$
declare
  owner uuid := (select id from auth.users order by created_at asc limit 1);
  t text;
begin
  foreach t in array array[
    'expenses', 'gym_sessions', 'investment_transactions',
    'insurance_policies', 'income_entries', 'savings_snapshots'
  ] loop
    if owner is not null then
      execute format('update public.%I set user_id = $1 where user_id is null', t) using owner;
    else
      execute format('delete from public.%I where user_id is null', t);
    end if;
  end loop;
end $$;

alter table public.expenses                alter column user_id set not null;
alter table public.gym_sessions            alter column user_id set not null;
alter table public.investment_transactions alter column user_id set not null;
alter table public.insurance_policies      alter column user_id set not null;
alter table public.income_entries          alter column user_id set not null;

-- ── 2. Tracker logs: month always matches date, one log per tracker per day ─

create or replace function public.gym_sessions_set_month()
returns trigger language plpgsql as $$
begin
  new.month := to_char(new.date, 'YYYY-MM');
  return new;
end $$;

drop trigger if exists gym_sessions_set_month on public.gym_sessions;
create trigger gym_sessions_set_month
  before insert or update of date, month on public.gym_sessions
  for each row execute function public.gym_sessions_set_month();

update public.gym_sessions
  set month = to_char(date, 'YYYY-MM')
  where month is distinct from to_char(date, 'YYYY-MM');

delete from public.gym_sessions g
  where g.id not in (
    select distinct on (user_id, tracker_id, date) id
    from public.gym_sessions
    order by user_id, tracker_id, date, created_at asc, id
  );

create unique index if not exists gym_sessions_user_tracker_date_key
  on public.gym_sessions (user_id, tracker_id, date);

-- ── 3. Investments: the same statement line can't be imported twice ─────────
-- Only rows with a statement reference are deduplicated; manual rows without
-- one may legitimately repeat (e.g. two identical buys on one day).

delete from public.investment_transactions t
  where t.trans_no is not null
    and t.id not in (
      select distinct on (user_id, asset, date, tx_type, amount, trans_no) id
      from public.investment_transactions
      where trans_no is not null
      order by user_id, asset, date, tx_type, amount, trans_no, created_at asc, id
    );

create unique index if not exists investment_transactions_statement_line_key
  on public.investment_transactions (user_id, asset, date, tx_type, amount, trans_no)
  where trans_no is not null;

-- ── 4. Value checks ─────────────────────────────────────────────────────────
-- Added NOT VALID so they always apply to new writes, then validated against
-- existing rows. If old rows break a rule, the rule stays enforced for new data
-- and a NOTICE names it so the old rows can be fixed by hand.

create or replace function pg_temp.add_check(tbl text, cname text, expr text)
returns void language plpgsql as $$
begin
  if not exists (select 1 from pg_constraint where conname = cname) then
    execute format('alter table public.%I add constraint %I check (%s) not valid', tbl, cname, expr);
  end if;
  begin
    execute format('alter table public.%I validate constraint %I', tbl, cname);
  exception when check_violation then
    raise notice 'Existing rows in % break %; new rows are still checked.', tbl, cname;
  end;
end $$;

select pg_temp.add_check('expenses', 'expenses_amount_positive', 'amount > 0');
select pg_temp.add_check('income_entries', 'income_entries_amount_positive', 'amount > 0');
select pg_temp.add_check('savings_snapshots', 'savings_snapshots_month_format',
  $c$month ~ '^\d{4}-(0[1-9]|1[0-2])$'$c$);
select pg_temp.add_check('gym_sessions', 'gym_sessions_month_format',
  $c$month ~ '^\d{4}-(0[1-9]|1[0-2])$'$c$);
select pg_temp.add_check('insurance_policies', 'insurance_policies_amounts_nonneg',
  'sum_assured >= 0 and (premium is null or premium >= 0)');
select pg_temp.add_check('insurance_bonuses', 'insurance_bonuses_amount_nonneg', 'amount >= 0');
select pg_temp.add_check('app_settings', 'app_settings_numbers_valid',
  'salary >= 0 and emergency_fund_target >= 0 and gym_session_cost >= 0
   and gym_sessions_per_week between 0 and 7 and sheet_sync_interval_seconds >= 15');
select pg_temp.add_check('app_settings', 'app_settings_json_shapes',
  $c$jsonb_typeof(budget) = 'array'
    and jsonb_typeof(payment_methods) = 'array'
    and jsonb_typeof(investment_goals) = 'array'
    and jsonb_typeof(trackers) = 'array'
    and jsonb_typeof(extra_income) = 'array'
    and jsonb_typeof(gamification) = 'object'
    and jsonb_typeof(tracking_reminders) = 'object'$c$);

-- ── 5. updated_at maintained by the database ───────────────────────────────

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists app_settings_set_updated_at on public.app_settings;
create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

drop trigger if exists insurance_policies_set_updated_at on public.insurance_policies;
create trigger insurance_policies_set_updated_at
  before update on public.insurance_policies
  for each row execute function public.set_updated_at();

drop trigger if exists savings_snapshots_set_updated_at on public.savings_snapshots;
create trigger savings_snapshots_set_updated_at
  before update on public.savings_snapshots
  for each row execute function public.set_updated_at();

-- ── 6. Indexes for per-user date-range queries ─────────────────────────────

create index if not exists expenses_user_date_idx
  on public.expenses (user_id, date desc);
create index if not exists investment_transactions_user_date_idx
  on public.investment_transactions (user_id, date desc);

-- ── 7. Storage: users can delete their own insurance documents ─────────────

drop policy if exists "insurance_docs_delete_own" on storage.objects;
create policy "insurance_docs_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'insurance-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ── 8. All-or-nothing write functions ──────────────────────────────────────
-- SECURITY INVOKER: row-level security still applies, and user_id is always
-- the caller's, whatever the payload says.

-- Replaces the caller's Google Sheet expenses in one transaction, so a failed
-- insert can no longer leave them deleted.
create or replace function public.replace_sheet_expenses(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  inserted integer;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows must be a JSON array' using errcode = '22023';
  end if;

  delete from public.expenses where user_id = uid and source = 'google_sheet';

  insert into public.expenses (user_id, date, category, description, amount, payment_method, source, sheet_row_key)
  select uid, r.date, r.category, coalesce(r.description, ''), r.amount,
         coalesce(r.payment_method, 'Card'), 'google_sheet', r.sheet_row_key
  from jsonb_populate_recordset(null::public.expenses, p_rows) r;

  get diagnostics inserted = row_count;
  return inserted;
end $$;

-- Imports statement rows in one transaction, skipping lines already imported.
create or replace function public.import_investment_transactions(p_rows jsonb)
returns setof public.investment_transactions
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows must be a JSON array' using errcode = '22023';
  end if;

  return query
  insert into public.investment_transactions (
    user_id, date, asset, tx_type, amount, units, price, notes, source, trans_no,
    description, deposit_amount, interest_amount, withdrawal_amount,
    withholding_tax_amount, balance_amount
  )
  select uid, r.date, r.asset, r.tx_type, coalesce(r.amount, 0), r.units, r.price,
         coalesce(r.notes, ''), coalesce(r.source, 'manual'), nullif(trim(r.trans_no), ''),
         coalesce(r.description, ''), r.deposit_amount, r.interest_amount,
         r.withdrawal_amount, r.withholding_tax_amount, r.balance_amount
  from jsonb_populate_recordset(null::public.investment_transactions, p_rows) r
  on conflict do nothing
  returning *;
end $$;

revoke all on function public.replace_sheet_expenses(jsonb) from public, anon;
revoke all on function public.import_investment_transactions(jsonb) from public, anon;
grant execute on function public.replace_sheet_expenses(jsonb) to authenticated;
grant execute on function public.import_investment_transactions(jsonb) to authenticated;

notify pgrst, 'reload schema';
