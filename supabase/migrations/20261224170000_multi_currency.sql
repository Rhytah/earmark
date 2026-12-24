-- Multi-currency entries. amount stays in UGX (the home currency) so every total,
-- budget and report keeps working; foreign entries also keep what was actually
-- paid and the rate used:
--   currency         'UGX' (default) or another ISO code, e.g. 'USD', 'KES'
--   original_amount  the amount in that currency
--   fx_rate          UGX per 1 unit of that currency at the time
-- app_settings.currencies lists the currencies a user works with and their rates.
-- Safe to run more than once.

alter table public.expenses
  add column if not exists currency text not null default 'UGX',
  add column if not exists original_amount numeric,
  add column if not exists fx_rate numeric;
alter table public.income_entries
  add column if not exists currency text not null default 'UGX',
  add column if not exists original_amount numeric,
  add column if not exists fx_rate numeric;

alter table public.app_settings
  add column if not exists currencies jsonb not null default '[]'::jsonb;

create or replace function pg_temp.add_check(tbl text, cname text, expr text)
returns void language plpgsql as $$
begin
  if not exists (select 1 from pg_constraint where conname = cname) then
    execute format('alter table public.%I add constraint %I check (%s)', tbl, cname, expr);
  end if;
end $$;

select pg_temp.add_check('expenses', 'expenses_currency_valid',
  $c$currency ~ '^[A-Z]{3}$' and (currency = 'UGX'
     or (original_amount > 0 and fx_rate > 0))$c$);
select pg_temp.add_check('income_entries', 'income_entries_currency_valid',
  $c$currency ~ '^[A-Z]{3}$' and (currency = 'UGX'
     or (original_amount > 0 and fx_rate > 0))$c$);
select pg_temp.add_check('app_settings', 'app_settings_currencies_shape',
  $c$jsonb_typeof(currencies) = 'array' and jsonb_array_length(currencies) <= 20$c$);

notify pgrst, 'reload schema';
