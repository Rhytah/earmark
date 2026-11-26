-- Integrity hardening, part 2. Safe to run more than once.

-- ── 1. RLS: evaluate auth.uid() once per query, not once per row ────────────
-- (Supabase advisor: auth_rls_initplan.) Same rules as before.

drop policy if exists "expenses_user_own" on public.expenses;
create policy "expenses_user_own" on public.expenses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "gym_sessions_user_own" on public.gym_sessions;
create policy "gym_sessions_user_own" on public.gym_sessions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "savings_snapshots_user_own" on public.savings_snapshots;
create policy "savings_snapshots_user_own" on public.savings_snapshots for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "investment_transactions_user_own" on public.investment_transactions;
create policy "investment_transactions_user_own" on public.investment_transactions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "insurance_policies_user_own" on public.insurance_policies;
create policy "insurance_policies_user_own" on public.insurance_policies for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "income_entries_user_own" on public.income_entries;
create policy "income_entries_user_own" on public.income_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "app_settings_user_own" on public.app_settings;
create policy "app_settings_user_own" on public.app_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "insurance_bonuses_user_own" on public.insurance_bonuses;
create policy "insurance_bonuses_user_own" on public.insurance_bonuses for all to authenticated
  using (exists (select 1 from public.insurance_policies p
                 where p.id = policy_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.insurance_policies p
                      where p.id = policy_id and p.user_id = (select auth.uid())));

-- Documents must also point at a file inside the caller's own storage folder.
drop policy if exists "insurance_documents_user_own" on public.insurance_documents;
create policy "insurance_documents_user_own" on public.insurance_documents for all to authenticated
  using (exists (select 1 from public.insurance_policies p
                 where p.id = policy_id and p.user_id = (select auth.uid())))
  with check (
    split_part(file_path, '/', 1) = (select auth.uid())::text
    and exists (select 1 from public.insurance_policies p
                where p.id = policy_id and p.user_id = (select auth.uid()))
  );

-- ── 2. More value checks (same NOT VALID + validate approach as part 1) ─────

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

-- Receipts must live in the owner's storage folder.
select pg_temp.add_check('expenses', 'expenses_receipt_path_owned',
  $c$receipt_path is null or split_part(receipt_path, '/', 1) = user_id::text$c$);

-- Known sources only.
select pg_temp.add_check('expenses', 'expenses_source_known',
  $c$source in ('manual', 'google_sheet')$c$);
select pg_temp.add_check('investment_transactions', 'investment_transactions_source_known',
  $c$source in ('manual', 'statement_upload')$c$);
select pg_temp.add_check('insurance_policies', 'insurance_policies_source_known',
  $c$source in ('ai', 'manual')$c$);

-- Length limits, so one row can't hold megabytes of text.
select pg_temp.add_check('expenses', 'expenses_text_lengths',
  'char_length(category) between 1 and 100 and char_length(description) <= 1000
   and char_length(payment_method) <= 100 and char_length(coalesce(sheet_row_key, '''')) <= 500
   and char_length(coalesce(receipt_name, '''')) <= 300');
select pg_temp.add_check('income_entries', 'income_entries_text_lengths',
  'char_length(source) between 1 and 200 and char_length(description) <= 1000
   and char_length(payment_method) <= 100');
select pg_temp.add_check('investment_transactions', 'investment_transactions_text_lengths',
  'char_length(asset) between 1 and 200 and char_length(notes) <= 2000
   and char_length(description) <= 2000 and char_length(coalesce(trans_no, '''')) <= 100');
select pg_temp.add_check('insurance_policies', 'insurance_policies_text_lengths',
  'char_length(coalesce(insurer, '''')) <= 200 and char_length(coalesce(policy_number, '''')) <= 100
   and char_length(coalesce(policy_type, '''')) <= 200 and char_length(currency) between 1 and 10');
select pg_temp.add_check('gym_sessions', 'gym_sessions_tracker_id_length',
  'char_length(tracker_id) between 1 and 100');
select pg_temp.add_check('app_settings', 'app_settings_text_lengths',
  'char_length(app_title) <= 100 and char_length(sheet_sync_url) <= 2000');

-- ── 3. Save analysed insurance policies in one transaction ─────────────────
-- Previously policy, bonuses and documents were separate requests; a failure
-- part-way left half-saved policies that a retry then duplicated.

create or replace function public.save_insurance_policies(p_policies jsonb, p_documents jsonb default '[]')
returns setof public.insurance_policies
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pol jsonb;
  saved public.insurance_policies;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_policies) is distinct from 'array' then
    raise exception 'p_policies must be a JSON array' using errcode = '22023';
  end if;

  for pol in select value from jsonb_array_elements(p_policies) loop
    insert into public.insurance_policies (
      user_id, insurer, policy_number, policy_type, sum_assured, currency,
      start_date, maturity_date, premium, premium_frequency, status, source
    )
    select uid, r.insurer, r.policy_number, r.policy_type, coalesce(r.sum_assured, 0),
           coalesce(r.currency, 'UGX'), r.start_date, r.maturity_date, r.premium,
           r.premium_frequency, coalesce(r.status, 'active'), coalesce(r.source, 'ai')
    from jsonb_populate_record(null::public.insurance_policies, pol) r
    returning * into saved;

    insert into public.insurance_bonuses (policy_id, bonus_type, amount, bonus_year)
    select saved.id, coalesce(b.bonus_type, 'bonus'), coalesce(b.amount, 0), b.bonus_year
    from jsonb_populate_recordset(null::public.insurance_bonuses, coalesce(pol -> 'bonuses', '[]'::jsonb)) b;

    insert into public.insurance_documents (policy_id, file_path, file_name)
    select saved.id, d.file_path, d.file_name
    from jsonb_populate_recordset(null::public.insurance_documents, coalesce(p_documents, '[]'::jsonb)) d;

    return next saved;
  end loop;
end $$;

revoke all on function public.save_insurance_policies(jsonb, jsonb) from public, anon;
grant execute on function public.save_insurance_policies(jsonb, jsonb) to authenticated;

-- ── 4. Per-user daily quota for paid AI edge functions ─────────────────────

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  calls int not null default 0 check (calls >= 0),
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;
drop policy if exists "ai_usage_select_own" on public.ai_usage;
create policy "ai_usage_select_own" on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()));
-- No insert/update/delete policies: only consume_ai_quota can write.

-- Counts one call for the caller; returns false once today's limit is reached.
create or replace function public.consume_ai_quota(p_limit int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  used int;
begin
  if uid is null then
    return false;
  end if;
  insert into public.ai_usage as u (user_id, day, calls)
  values (uid, current_date, 1)
  on conflict (user_id, day) do update
    set calls = u.calls + 1
    where u.calls < greatest(p_limit, 0)
  returning calls into used;
  return used is not null;
end $$;

revoke all on function public.consume_ai_quota(int) from public, anon;
grant execute on function public.consume_ai_quota(int) to authenticated;

-- ── 5. Pin search_path on functions (Supabase advisor: function_search_path_mutable)

alter function public.gym_sessions_set_month() set search_path = '';
alter function public.set_updated_at() set search_path = '';
alter function public.replace_sheet_expenses(jsonb) set search_path = '';
alter function public.import_investment_transactions(jsonb) set search_path = '';

notify pgrst, 'reload schema';
