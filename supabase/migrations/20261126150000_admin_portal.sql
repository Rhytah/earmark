-- Admin portal. Safe to run more than once.
--
-- Privacy model: admins see account info (email, sign-up / last sign-in,
-- suspension) and *counts* of each user's records. They never get amounts,
-- descriptions, categories or files. Normal RLS is unchanged: admins have no
-- extra read access to any app table.
--
-- Granting admin is SQL-only (Supabase SQL editor), never from the app:
--   insert into public.admins (user_id, role)
--   select id, 'admin' from auth.users where email = 'someone@example.com';
--   -- role 'viewer' = read-only portal, 'admin' = can also take actions.

-- ── 1. Admins ───────────────────────────────────────────────────────────────

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'viewer' check (role in ('viewer', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- Users may see only their own admin row (so the app knows to show the portal).
-- No insert/update/delete policies: changes happen only in the SQL editor.
drop policy if exists "admins_select_own" on public.admins;
create policy "admins_select_own" on public.admins for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.is_admin(p_min_role text default 'viewer')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a
    where a.user_id = auth.uid()
      and (p_min_role = 'viewer' or a.role = 'admin')
  );
$$;

revoke all on function public.is_admin(text) from public, anon;
grant execute on function public.is_admin(text) to authenticated;

-- ── 2. Audit log ───────────────────────────────────────────────────────────
-- No foreign keys on purpose: entries must survive deletion of either the
-- admin or the target account. Emails are snapshotted for the same reason.

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  admin_email text,
  action text not null check (action in ('suspend', 'unsuspend', 'delete', 'set_ai_limit')),
  target_user_id uuid not null,
  target_email text,
  details jsonb not null default '{}'::jsonb,
  result text not null default 'done' check (result in ('started', 'done', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_target_idx on public.admin_audit_log (target_user_id);

alter table public.admin_audit_log enable row level security;
drop policy if exists "admin_audit_log_select_admins" on public.admin_audit_log;
create policy "admin_audit_log_select_admins" on public.admin_audit_log for select to authenticated
  using ((select public.is_admin('viewer')));
-- Writes only via security-definer functions below or the admin-actions edge function.

-- ── 3. Per-user AI limit override ──────────────────────────────────────────

create table if not exists public.user_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ai_daily_limit int check (ai_daily_limit is null or ai_daily_limit between 0 and 10000),
  updated_at timestamptz not null default now()
);
alter table public.user_limits enable row level security;
drop policy if exists "user_limits_select_own" on public.user_limits;
create policy "user_limits_select_own" on public.user_limits for select to authenticated
  using (user_id = (select auth.uid()));

-- Quota now honours a per-user override when one is set.
create or replace function public.consume_ai_quota(p_limit int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  lim int;
  used int;
begin
  if uid is null then
    return false;
  end if;
  lim := coalesce((select l.ai_daily_limit from public.user_limits l where l.user_id = uid), p_limit);
  if lim <= 0 then
    return false;
  end if;
  insert into public.ai_usage as u (user_id, day, calls)
  values (uid, current_date, 1)
  on conflict (user_id, day) do update
    set calls = u.calls + 1
    where u.calls < lim
  returning calls into used;
  return used is not null;
end $$;

-- ── 4. Admin read functions (viewer or admin) ──────────────────────────────

create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('viewer') then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users_total',      (select count(*) from auth.users),
    'signups_7d',       (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'signups_30d',      (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'active_7d',        (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'suspended',        (select count(*) from auth.users where banned_until > now()),
    'ai_scans_today',   (select coalesce(sum(calls), 0) from public.ai_usage where day = current_date),
    'ai_scans_30d',     (select coalesce(sum(calls), 0) from public.ai_usage where day > current_date - 30)
  );
end $$;

create or replace function public.admin_list_users(
  p_search text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  user_id uuid,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  admin_role text,
  expenses_count bigint,
  income_count bigint,
  tracker_logs_count bigint,
  investments_count bigint,
  policies_count bigint,
  files_count bigint,
  ai_scans_today int,
  ai_daily_limit int,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('viewer') then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, u.created_at, u.last_sign_in_at, u.banned_until, a.role,
         (select count(*) from public.expenses x where x.user_id = u.id),
         (select count(*) from public.income_entries x where x.user_id = u.id),
         (select count(*) from public.gym_sessions x where x.user_id = u.id),
         (select count(*) from public.investment_transactions x where x.user_id = u.id),
         (select count(*) from public.insurance_policies x where x.user_id = u.id),
         (select count(*) from storage.objects o
            where o.bucket_id in ('expense-receipts', 'insurance-docs')
              and split_part(o.name, '/', 1) = u.id::text),
         coalesce((select g.calls from public.ai_usage g where g.user_id = u.id and g.day = current_date), 0),
         (select l.ai_daily_limit from public.user_limits l where l.user_id = u.id),
         count(*) over ()
  from auth.users u
  left join public.admins a on a.user_id = u.id
  where p_search is null or p_search = '' or u.email ilike '%' || p_search || '%'
  order by u.created_at desc
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
end $$;

-- ── 5. Admin write function: AI limit (admin role only, audited) ───────────
-- Suspend / unsuspend / delete need the Auth admin API, so they live in the
-- admin-actions edge function, which writes to the same audit log.

create or replace function public.admin_set_ai_limit(
  p_user_id uuid,
  p_daily_limit int,          -- null = back to the app default
  p_clear_today boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if not public.is_admin('admin') then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'No such user' using errcode = 'P0002';
  end if;

  if p_daily_limit is null then
    delete from public.user_limits where user_id = p_user_id;
  else
    insert into public.user_limits (user_id, ai_daily_limit, updated_at)
    values (p_user_id, p_daily_limit, now())
    on conflict (user_id) do update set ai_daily_limit = excluded.ai_daily_limit, updated_at = now();
  end if;

  if p_clear_today then
    delete from public.ai_usage where user_id = p_user_id and day = current_date;
  end if;

  insert into public.admin_audit_log (admin_id, admin_email, action, target_user_id, target_email, details)
  values (me, (select email from auth.users where id = me), 'set_ai_limit', p_user_id,
          (select email from auth.users where id = p_user_id),
          jsonb_build_object('daily_limit', p_daily_limit, 'cleared_today', p_clear_today));
end $$;

revoke all on function public.admin_stats() from public, anon;
revoke all on function public.admin_list_users(text, int, int) from public, anon;
revoke all on function public.admin_set_ai_limit(uuid, int, boolean) from public, anon;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.admin_list_users(text, int, int) to authenticated;
grant execute on function public.admin_set_ai_limit(uuid, int, boolean) to authenticated;

notify pgrst, 'reload schema';
