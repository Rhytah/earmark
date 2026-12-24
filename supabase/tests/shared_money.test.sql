-- Run with: supabase test db   (needs Docker / local Supabase)
-- Splits, balances and settling up; recurring bills; savings goals.

begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'a@test.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@test.local', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'c@test.local', 'authenticated', 'authenticated');

create or replace function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;
create temp table ids (k text primary key, v text) on commit drop;
grant all on ids to authenticated;

-- A creates "Home" and B joins.
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
insert into ids select 'p', (public.create_shared_profile('Home')).id::text;
insert into ids select 'inv', (public.create_shared_invite((select v::uuid from ids where k = 'p'), 'b@test.local')).token;
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
select public.accept_shared_invite((select v from ids where k = 'inv'));

-- ── Splits ─────────────────────────────────────────────────────────────────
-- A pays 10,000 split equally; B pays 4,000 not split; A logs 6,000 that B paid, custom 1,000 / 5,000.
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
insert into public.expenses (date, category, description, amount, shared_profile_id)
values ('2026-12-01', 'Food', 'equal', 10000, (select v::uuid from ids where k = 'p'));
select is((select jsonb_array_length(split -> 'members') from public.expenses where description = 'equal'), 2,
  'an equal split records the members at the time');

insert into public.expenses (date, category, description, amount, shared_profile_id, paid_by, split)
values ('2026-12-02', 'Food', 'custom', 6000, (select v::uuid from ids where k = 'p'),
        '22222222-2222-2222-2222-222222222222',
        jsonb_build_object('mode', 'custom', 'shares', jsonb_build_object(
          '11111111-1111-1111-1111-111111111111', 5000, '22222222-2222-2222-2222-222222222222', 1000)));

select throws_ok(
  $$insert into public.expenses (date, category, amount, shared_profile_id, split)
    values ('2026-12-02', 'Food', 6000, (select v::uuid from ids where k = 'p'),
            '{"mode":"custom","shares":{"11111111-1111-1111-1111-111111111111":1000}}')$$,
  '23514', null, 'custom shares must add up to the amount');
select throws_ok(
  $$insert into public.expenses (date, category, amount, shared_profile_id, paid_by)
    values ('2026-12-02', 'Food', 10, (select v::uuid from ids where k = 'p'), '33333333-3333-3333-3333-333333333333')$$,
  '23514', null, 'the payer must be a member');

select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
insert into public.expenses (date, category, description, amount, shared_profile_id, split)
values ('2026-12-03', 'Food', 'none', 4000, (select v::uuid from ids where k = 'p'), '{"mode":"none"}');

-- A paid 10,000 (owes 5,000 of it) and owes 5,000 of B's 6,000 → A net 0.
-- B paid 6,000 (owes 1,000 of it) and owes 5,000 of A's 10,000 → B net 0.
select is((select net from public.shared_profile_balances((select v::uuid from ids where k = 'p'))
           where user_id = '11111111-1111-1111-1111-111111111111'), 0::numeric, 'A is square');

-- Another equal expense paid by B: A now owes B 3,000.
insert into public.expenses (date, category, description, amount, shared_profile_id)
values ('2026-12-04', 'Food', 'equal 2', 6000, (select v::uuid from ids where k = 'p'));
select is((select net from public.shared_profile_balances((select v::uuid from ids where k = 'p'))
           where user_id = '22222222-2222-2222-2222-222222222222'), 3000::numeric, 'B is owed 3,000');

-- ── Settling up ────────────────────────────────────────────────────────────
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
insert into public.shared_settlements (profile_id, from_user, to_user, amount)
values ((select v::uuid from ids where k = 'p'), '11111111-1111-1111-1111-111111111111',
        '22222222-2222-2222-2222-222222222222', 3000);
select is((select net from public.shared_profile_balances((select v::uuid from ids where k = 'p'))
           where user_id = '11111111-1111-1111-1111-111111111111'), 0::numeric, 'a payment settles the balance');
select throws_ok(
  $$insert into public.shared_settlements (profile_id, from_user, to_user, amount)
    values ((select v::uuid from ids where k = 'p'), '11111111-1111-1111-1111-111111111111',
            '33333333-3333-3333-3333-333333333333', 10)$$,
  '42501', null, 'payments are only between members');

-- A non-member sees no balances.
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');
select is((select count(*)::int from public.shared_profile_balances((select v::uuid from ids where k = 'p'))), 0,
  'a non-member gets no balances');

-- ── Shared budget ──────────────────────────────────────────────────────────
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
update public.shared_profiles set budget = '[{"category":"Food","amount":500000}]' where id = (select v::uuid from ids where k = 'p');
select is((select jsonb_array_length(budget) from public.shared_profiles where id = (select v::uuid from ids where k = 'p')), 1,
  'any member can edit the shared budget');
select throws_ok(
  $$update public.shared_profiles set name = 'Mine' where id = (select v::uuid from ids where k = 'p')$$,
  '42501', null, 'only the owner renames');

-- ── Recurring bills ────────────────────────────────────────────────────────
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
insert into public.recurring_items (name, category, amount, frequency, anchor_date)
values ('Rent', 'Housing', 800000, 'monthly', '2026-01-31');
select is((select next_due from public.recurring_items where name = 'Rent'), '2026-01-31'::date, 'first due date is the anchor');
select public.log_recurring_item((select id from public.recurring_items where name = 'Rent'));
select is((select next_due from public.recurring_items where name = 'Rent'), '2026-02-28'::date,
  'months clamp to the last day');
select public.skip_recurring_item((select id from public.recurring_items where name = 'Rent'));
select is((select next_due from public.recurring_items where name = 'Rent'), '2026-03-31'::date,
  'and go back to the 31st afterwards');
select is((select count(*)::int from public.expenses where description = 'Rent' and date = '2026-01-31'), 1,
  'logging made the expense');

update public.recurring_items set auto_log = true, anchor_date = current_date - 14, frequency = 'weekly', period_index = 0
  where name = 'Rent';
select is(public.process_due_recurring(), 3, 'auto-log catches up every missed week (14 days ago, 7 days ago, today)');

-- ── Savings goals ──────────────────────────────────────────────────────────
insert into public.savings_goals (name, target, shared_profile_id)
values ('Holiday', 1000000, (select v::uuid from ids where k = 'p'));
select pg_temp.act_as('22222222-2222-2222-2222-222222222222');
insert into public.savings_contributions (goal_id, amount)
values ((select id from public.savings_goals where name = 'Holiday'), 250000);
select is((select sum(amount) from public.savings_contributions), 250000::numeric,
  'members contribute to a shared goal');

select * from finish();
rollback;
