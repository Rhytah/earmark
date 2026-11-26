-- Run with: supabase test db
-- Admin portal permissions: who can read what, who can change what.

begin;
create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'admin@test.local',  'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'viewer@test.local', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'user@test.local',   'authenticated', 'authenticated');
insert into public.admins (user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'admin'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'viewer');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

-- ── Regular user ───────────────────────────────────────────────────────────
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000003');
insert into public.expenses (date, category, description, amount) values ('2026-11-01', 'Food', 'secret lunch', 42000);

select throws_ok($$select public.admin_stats()$$, '42501', null, 'regular user cannot read admin stats');
select throws_ok($$select * from public.admin_list_users()$$, '42501', null, 'regular user cannot list users');
select throws_ok($$insert into public.admins (user_id, role) values ('aaaaaaaa-0000-0000-0000-000000000003', 'admin')$$,
  '42501', null, 'regular user cannot make themselves admin');
select is((select count(*)::int from public.admin_audit_log), 0, 'regular user cannot read the audit log');

-- ── Viewer ─────────────────────────────────────────────────────────────────
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000002');

select is((select (public.admin_stats() ->> 'users_total')::int), 3, 'viewer can read stats');
select is((select expenses_count::int from public.admin_list_users('user@test')), 1,
  'viewer sees the user''s record counts');
select is((select count(*)::int from public.expenses), 0, 'viewer still cannot read the user''s expenses');
select throws_ok($$select public.admin_set_ai_limit('aaaaaaaa-0000-0000-0000-000000000003', 5)$$,
  '42501', null, 'viewer cannot change AI limits');
-- RLS has no update policy on admins, so this silently matches 0 rows.
update public.admins set role = 'admin' where user_id = 'aaaaaaaa-0000-0000-0000-000000000002';
select is((select role from public.admins where user_id = 'aaaaaaaa-0000-0000-0000-000000000002'), 'viewer',
  'viewer role unchanged after attempted self-promotion');

-- ── Admin ──────────────────────────────────────────────────────────────────
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.admin_set_ai_limit('aaaaaaaa-0000-0000-0000-000000000003', 1, true);

select is((select action || ':' || target_email from public.admin_audit_log), 'set_ai_limit:user@test.local',
  'admin action is written to the audit log');

-- Custom limit applies to the user
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000003');
select ok(public.consume_ai_quota(30), 'custom limit 1: first scan allowed');
select ok(not public.consume_ai_quota(30), 'custom limit 1: second scan refused despite app default 30');

-- Audit log can't be tampered with by admins either
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
delete from public.admin_audit_log;
update public.admin_audit_log set result = 'failed';
select is((select count(*)::int from public.admin_audit_log where result = 'done'), 1,
  'audit log cannot be edited or deleted through the API');

select * from finish();
rollback;
