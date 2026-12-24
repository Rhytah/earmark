-- Run with: supabase test db   (needs Docker / local Supabase)
-- Shared profiles: who sees what, invites, importing, leaving.

begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'a@test.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@test.local', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'c@test.local', 'authenticated', 'authenticated');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

-- ── A has personal entries and creates a profile ───────────────────────────
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
insert into public.expenses (date, category, description, amount)
values ('2026-11-01', 'Food', 'A personal 1', 100), ('2026-12-01', 'Food', 'A personal 2', 200);
insert into public.income_entries (date, source, amount) values ('2026-11-01', 'Salary', 5000);

create temp table ids (k text primary key, v text) on commit drop;
grant all on ids to authenticated;
insert into ids select 'profile', (public.create_shared_profile('Home')).id::text;

select is((select role from public.shared_profile_members where user_id = auth.uid()), 'owner',
  'creator is the owner');

insert into ids select 'email_invite', (public.create_shared_invite((select v::uuid from ids where k = 'profile'), ' B@Test.Local ')).token;
insert into ids select 'link_invite', (public.create_shared_invite((select v::uuid from ids where k = 'profile'))).token;

select is((select email from public.shared_profile_invites where token = (select v from ids where k = 'email_invite')),
  'b@test.local', 'invite email is normalised');

-- ── C can't see anything and can't use B's email invite ────────────────────
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');
select is((select count(*)::int from public.shared_profiles), 0, 'non-member sees no profiles');
select is((select count(*)::int from public.shared_profile_invites), 0, 'non-member sees no invites');
select is((select count(*)::int from public.my_shared_invites()), 0, 'invite for B is not listed for C');
select throws_ok(
  $$select public.accept_shared_invite((select v from ids where k = 'email_invite'))$$,
  '42501', null, 'cannot accept an invite sent to another email');
select throws_ok(
  $$insert into public.expenses (date, category, amount, shared_profile_id)
    values ('2026-11-01', 'Food', 1, (select v::uuid from ids where k = 'profile'))$$,
  '42501', null, 'non-member cannot add to the profile');

-- ── B accepts by email; sees the invite in-app first ───────────────────────
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
select is((select profile_name from public.my_shared_invites()), 'Home', 'B sees the invite in the app');
select is(public.accept_shared_invite(p_invite_id := (select id from public.my_shared_invites())) is not null, true,
  'B joins by invite id');
select is((select count(*)::int from public.expenses), 0, 'B does not see A''s personal expenses');

insert into public.expenses (date, category, description, amount, shared_profile_id)
values ('2026-11-02', 'Food', 'B shared', 300, (select v::uuid from ids where k = 'profile'));
insert into public.expenses (date, category, description, amount)
values ('2026-11-02', 'Food', 'B personal', 400);

-- ── A imports (copy), and sees B's shared entry but not B's personal one ──
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
select is((select expenses_count from public.import_into_shared_profile(
            (select v::uuid from ids where k = 'profile'), 'copy', array['expenses'])), 2,
  'copy brings in both personal expenses');
select is((select expenses_count from public.import_into_shared_profile(
            (select v::uuid from ids where k = 'profile'), 'copy', array['expenses'])), 0,
  'copying again adds nothing');
select is((select count(*)::int from public.expenses where shared_profile_id is null), 2,
  'copies leave the personal entries in place');
select is((select count(*)::int from public.expenses where description = 'B shared'), 1, 'A sees B''s shared entry');
select is((select count(*)::int from public.expenses where description = 'B personal'), 0, 'A does not see B''s personal entry');

-- Members edit each other's shared entries, but can't take them out of the profile.
update public.expenses set amount = 350 where description = 'B shared';
select is((select amount from public.expenses where description = 'B shared'), 350::numeric,
  'a member can edit another member''s shared entry');
select throws_ok(
  $$update public.expenses set shared_profile_id = null where description = 'B shared'$$,
  '42501', null, 'a member cannot move another member''s entry out');
update public.expenses set user_id = '11111111-1111-1111-1111-111111111111' where description = 'B shared';
select is((select user_id::text from public.expenses where description = 'B shared'),
  '22222222-2222-2222-2222-222222222222', 'who logged an entry never changes');

-- A moves income in (move mode).
select is((select income_count from public.import_into_shared_profile(
            (select v::uuid from ids where k = 'profile'), 'move', array['income'])), 1,
  'move brings income in');
select is((select count(*)::int from public.income_entries where shared_profile_id is null), 0,
  'moved income leaves the personal list');

-- ── C joins by link; the link is single-use ────────────────────────────────
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');
select is(public.accept_shared_invite((select v from ids where k = 'link_invite')) is not null, true,
  'C joins by link');
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
select throws_ok(
  $$select public.accept_shared_invite((select v from ids where k = 'link_invite'))$$,
  'P0002', null, 'a used link cannot be used again');

-- ── A (owner) leaves: A's entries go home, B becomes owner ─────────────────
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
delete from public.shared_profile_members where user_id = auth.uid();
select is((select count(*)::int from public.income_entries where shared_profile_id is null), 1,
  'leaving brings moved entries back to personal');

select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
select is((select role from public.shared_profile_members where user_id = auth.uid()), 'owner',
  'the longest-standing member becomes owner');

select * from finish();
rollback;
