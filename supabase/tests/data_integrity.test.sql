-- Run with: supabase test db   (needs Docker / local Supabase)
-- Proves per-user isolation and the integrity rules from the hardening migrations.

begin;
create extension if not exists pgtap with schema extensions;

select plan(29);

-- Two users
insert into auth.users (id, email, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'a@test.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@test.local', 'authenticated', 'authenticated');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

-- ── User A writes data ──────────────────────────────────────────────────────
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');

insert into public.expenses (date, category, description, amount)
values ('2026-11-01', 'Food', 'A lunch', 15000);

insert into public.gym_sessions (date, month, tracker_id) values ('2026-11-02', 'wrong', 'gym');

select is((select user_id::text from public.expenses limit 1),
  '11111111-1111-1111-1111-111111111111', 'user_id defaults to the caller');

select is((select month from public.gym_sessions limit 1), '2026-11',
  'gym_sessions.month is derived from date, ignoring the client value');

select throws_ok(
  $$insert into public.gym_sessions (date, tracker_id) values ('2026-11-02', 'gym')$$,
  '23505', null, 'cannot log the same tracker twice on one day');

select throws_ok(
  $$insert into public.expenses (date, category, amount) values ('2026-11-01', 'Food', 0)$$,
  '23514', null, 'expense amount must be positive');

select throws_ok(
  $$insert into public.expenses (date, category, amount, receipt_path)
    values ('2026-11-01', 'Food', 10, '22222222-2222-2222-2222-222222222222/x.jpg')$$,
  '23514', null, 'receipt path must be in the owner''s folder');

select throws_ok(
  $$insert into public.expenses (date, category, amount, source) values ('2026-11-01', 'Food', 10, 'hacked')$$,
  '23514', null, 'unknown expense source rejected');

-- Sheet sync replaces only sheet rows, atomically
select is(public.replace_sheet_expenses(
  '[{"date":"2026-11-03","category":"Food","amount":100,"sheet_row_key":"r2"},
    {"date":"2026-11-04","category":"Food","amount":200,"sheet_row_key":"r3"}]'::jsonb), 2,
  'sheet sync inserts rows');
select is(public.replace_sheet_expenses(
  '[{"date":"2026-11-05","category":"Food","amount":300,"sheet_row_key":"r2"}]'::jsonb), 1,
  'sheet sync replaces previous sheet rows');
select is((select count(*)::int from public.expenses), 2, 'manual expense kept, old sheet rows replaced');

-- Investment import dedupes statement lines
select is((select count(*)::int from public.import_investment_transactions(
  '[{"date":"2026-11-01","asset":"Fund","tx_type":"deposit","amount":500,"trans_no":"T1","source":"statement_upload"}]'::jsonb)),
  1, 'investment import inserts new line');
select is((select count(*)::int from public.import_investment_transactions(
  '[{"date":"2026-11-01","asset":"Fund","tx_type":"deposit","amount":500,"trans_no":"T1","source":"statement_upload"}]'::jsonb)),
  0, 're-importing the same statement line is skipped');
select is((select count(*)::int from public.import_investment_transactions(
  '[{"date":"2026-11-02","asset":"Emergency fund","tx_type":"deposit","amount":500,"source":"emergency_fund"}]'::jsonb)),
  1, 'emergency fund entry is saved');
select throws_ok(
  $$insert into public.investment_transactions (date, asset, tx_type, amount, source)
    values ('2026-11-02', 'Fund', 'deposit', 10, 'hacked')$$,
  '23514', null, 'unknown investment source rejected');

-- Insurance: policy + bonuses + documents saved together, or not at all
select is((select count(*)::int from public.save_insurance_policies(
  '[{"insurer":"Acme","sum_assured":1000,"bonuses":[{"bonus_type":"reversionary","amount":50}]}]'::jsonb,
  '[{"file_path":"11111111-1111-1111-1111-111111111111/p.pdf","file_name":"p.pdf"}]'::jsonb)),
  1, 'insurance policy saved with its bonus and document');
select throws_ok(
  $$select public.save_insurance_policies(
    '[{"insurer":"Evil"}]'::jsonb,
    '[{"file_path":"22222222-2222-2222-2222-222222222222/p.pdf","file_name":"p.pdf"}]'::jsonb)$$,
  '42501', null, 'insurance document cannot point at another user''s file');
select is((select count(*)::int from public.insurance_policies), 1,
  'failed insurance save left no half-saved policy');
select is((select user_id::text from public.insurance_bonuses limit 1),
  '11111111-1111-1111-1111-111111111111', 'insurance bonus carries its owner');
select set_config('test.policy_id', (select id::text from public.insurance_policies limit 1), true);

-- AI quota
select ok(public.consume_ai_quota(2), 'AI quota: call 1 allowed');
select ok(public.consume_ai_quota(2), 'AI quota: call 2 allowed');
select ok(not public.consume_ai_quota(2), 'AI quota: call 3 refused');

-- ── User B cannot see or touch A's data ─────────────────────────────────────
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');

select is((select count(*)::int from public.expenses), 0, 'B sees none of A''s expenses');
select is((select count(*)::int from public.investment_transactions), 0, 'B sees none of A''s investments');

update public.expenses set amount = 1;
delete from public.gym_sessions;

select throws_ok(
  $$insert into public.expenses (user_id, date, category, amount)
    values ('11111111-1111-1111-1111-111111111111', '2026-11-01', 'Food', 10)$$,
  '42501', null, 'B cannot insert rows owned by A');

select throws_ok(
  format($$insert into public.insurance_bonuses (policy_id, bonus_type) values (%L, 'x')$$,
         current_setting('test.policy_id')),
  '23503', null, 'B cannot attach a bonus to A''s policy');
select throws_ok($$select * from public.find_orphaned_storage_files()$$,
  '42501', null, 'app users cannot call the orphan finder');

-- Back to A: nothing B did had any effect
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.gym_sessions) + (select count(*)::int from public.expenses where amount = 1),
  1, 'B''s update and delete did not affect A''s rows');

-- ── Orphaned storage files (service-side) ──────────────────────────────────
reset role;
update public.expenses set receipt_path = '11111111-1111-1111-1111-111111111111/kept.jpg'
  where description = 'A lunch';
insert into storage.objects (bucket_id, name, created_at) values
  ('expense-receipts', '11111111-1111-1111-1111-111111111111/kept.jpg',  now() - interval '3 days'),
  ('expense-receipts', '11111111-1111-1111-1111-111111111111/stray.jpg', now() - interval '3 days'),
  ('expense-receipts', '11111111-1111-1111-1111-111111111111/fresh.jpg', now()),
  ('insurance-docs',   '11111111-1111-1111-1111-111111111111/p.pdf',     now() - interval '3 days'),
  ('insurance-docs',   '33333333-3333-3333-3333-333333333333/gone.pdf',  now());
select is(
  (select string_agg(name || ':' || reason, ', ' order by name) from public.find_orphaned_storage_files()),
  '11111111-1111-1111-1111-111111111111/stray.jpg:unreferenced, 33333333-3333-3333-3333-333333333333/gone.pdf:owner_deleted',
  'orphan finder flags only unreferenced old files and deleted-owner files');

-- ── Account deletion removes every row the user owns ──────────────────────
select is(
  (select count(*)::int from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype <> 'c'),
  0, 'every foreign key to auth.users cascades on delete');

delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
select is(
  (select count(*)::int from (
     select user_id from public.expenses union all
     select user_id from public.gym_sessions union all
     select user_id from public.investment_transactions union all
     select user_id from public.insurance_policies union all
     select user_id from public.insurance_bonuses union all
     select user_id from public.insurance_documents union all
     select user_id from public.income_entries union all
     select user_id from public.ai_usage
   ) t where user_id = '11111111-1111-1111-1111-111111111111'),
  0, 'deleting the account removes all of the user''s rows');

select * from finish();
rollback;
