-- Part 3: owner column on insurance child rows + finding orphaned storage files.
-- Safe to run more than once.

-- ── 1. user_id on insurance_bonuses / insurance_documents ──────────────────
-- A composite foreign key guarantees the child's owner always equals the
-- parent policy's owner, so RLS can check user_id directly (no subquery).

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'insurance_policies_id_user_key') then
    alter table public.insurance_policies
      add constraint insurance_policies_id_user_key unique (id, user_id);
  end if;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['insurance_bonuses', 'insurance_documents'] loop
    execute format('alter table public.%I add column if not exists user_id uuid', t);
    execute format('alter table public.%I alter column user_id set default auth.uid()', t);
    execute format(
      'update public.%I c set user_id = p.user_id from public.insurance_policies p
       where p.id = c.policy_id and c.user_id is distinct from p.user_id', t);
    execute format('alter table public.%I alter column user_id set not null', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_policy_owner_fkey');
    execute format(
      'alter table public.%I add constraint %I foreign key (policy_id, user_id)
       references public.insurance_policies (id, user_id) on delete cascade on update cascade',
      t, t || '_policy_owner_fkey');
    execute format('create index if not exists %I on public.%I (user_id)', t || '_user_id_idx', t);
  end loop;
end $$;

drop policy if exists "insurance_bonuses_user_own" on public.insurance_bonuses;
create policy "insurance_bonuses_user_own" on public.insurance_bonuses for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "insurance_documents_user_own" on public.insurance_documents;
create policy "insurance_documents_user_own" on public.insurance_documents for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and split_part(file_path, '/', 1) = (select auth.uid())::text
  );

-- ── 2. Orphaned storage files ──────────────────────────────────────────────
-- Supabase blocks deleting storage files with SQL, so this only *finds* them;
-- the storage-cleanup edge function deletes them through the Storage API.
--
-- A file is orphaned when either:
--   • its top-level folder isn't an existing user (account was deleted), or
--   • no row references it and it's older than the grace period
--     (upload succeeded but saving the record failed, or the record was
--     deleted and removing the file failed).

create or replace function public.find_orphaned_storage_files(
  p_grace interval default interval '1 day',
  p_limit int default 1000
)
returns table (bucket_id text, name text, reason text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name,
         case when u.id is null then 'owner_deleted' else 'unreferenced' end as reason
  from storage.objects o
  left join auth.users u on u.id::text = split_part(o.name, '/', 1)
  where o.bucket_id in ('expense-receipts', 'insurance-docs')
    and (
      u.id is null
      or (
        o.created_at < now() - p_grace
        and not (
          (o.bucket_id = 'expense-receipts'
             and exists (select 1 from public.expenses e where e.receipt_path = o.name))
          or (o.bucket_id = 'insurance-docs'
             and exists (select 1 from public.insurance_documents d where d.file_path = o.name))
        )
      )
    )
  order by o.created_at
  limit greatest(p_limit, 0);
$$;

-- Only the service role (the cleanup function) may call it.
revoke all on function public.find_orphaned_storage_files(interval, int) from public, anon, authenticated;
grant execute on function public.find_orphaned_storage_files(interval, int) to service_role;

-- Lookups by path for the reference checks above.
create index if not exists expenses_receipt_path_idx
  on public.expenses (receipt_path) where receipt_path is not null;
create index if not exists insurance_documents_file_path_idx
  on public.insurance_documents (file_path);

notify pgrst, 'reload schema';
