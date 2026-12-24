-- SMS import rules (see src/lib/smsAutomation.js):
--   own_accounts: your own numbers / account digits / names; money between them is a transfer.
--   auto_senders: money senders whose new messages are added without asking (Android).
-- Safe to run more than once.

alter table public.app_settings
  add column if not exists sms_automation jsonb not null default '{"own_accounts":[],"auto_senders":[]}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_settings_sms_automation_shape') then
    alter table public.app_settings add constraint app_settings_sms_automation_shape
      check (jsonb_typeof(sms_automation) = 'object' and pg_column_size(sms_automation) < 8192);
  end if;
end $$;

notify pgrst, 'reload schema';
