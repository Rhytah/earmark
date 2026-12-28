-- Emergency fund entries are saved with source 'emergency_fund' (src/lib/setAside.js),
-- which the original rule did not list, so every one of them was refused.
-- Changes the rule only; no rows are touched. Safe to run more than once.

alter table public.investment_transactions
  drop constraint if exists investment_transactions_source_known,
  add constraint investment_transactions_source_known
    check (source in ('manual', 'statement_upload', 'emergency_fund')) not valid;

-- Separate step, as in the hardening migrations: an old row with another source
-- must not stop the fix. New rows are checked either way.
do $$
begin
  alter table public.investment_transactions validate constraint investment_transactions_source_known;
exception when check_violation then
  raise notice 'Existing rows in investment_transactions break investment_transactions_source_known; new rows are still checked.';
end $$;
