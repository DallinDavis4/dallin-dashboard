-- Alpaca paper is the only account the dashboard can send. MCP and Individual stay advice.
-- Pending MCP ideas are left pending on purpose: confirming them must not send them to Alpaca.
-- Ideas that already have an Alpaca order id keep that order by moving to alpaca_paper.

update public.robby_ideas
set account = 'alpaca_paper'
where account = 'mcp'
  and alpaca_order_id is not null
  and status in ('approved', 'executed', 'failed');

alter table public.robby_ideas drop constraint if exists robby_ideas_account_check;
alter table public.robby_ideas add constraint robby_ideas_account_check
  check (account in ('mcp', 'individual', 'alpaca_paper'));

alter table public.robby_ideas drop constraint if exists robby_ideas_advice_only;
alter table public.robby_ideas add constraint robby_ideas_advice_only
  check (
    account = 'alpaca_paper'
    or status in ('pending', 'rejected', 'expired')
  );

alter table public.robby_ideas drop constraint if exists robby_ideas_ticker_check;
alter table public.robby_ideas add constraint robby_ideas_ticker_check
  check (ticker ~ '^[A-Z][A-Z0-9./-]{0,23}$');

alter table public.robby_ideas add column if not exists occ_symbol text;
alter table public.robby_ideas add column if not exists contracts integer;
alter table public.robby_ideas add column if not exists order_qty numeric(18, 8);

alter table public.robby_ideas drop constraint if exists robby_ideas_occ_symbol_check;
alter table public.robby_ideas add constraint robby_ideas_occ_symbol_check
  check (occ_symbol is null or occ_symbol ~ '^[A-Z]{1,6}[0-9]{6}[CP][0-9]{8}$');

alter table public.robby_ideas drop constraint if exists robby_ideas_contracts_check;
alter table public.robby_ideas add constraint robby_ideas_contracts_check
  check (contracts is null or (contracts >= 1 and contracts <= 100));

alter table public.robby_messages add column if not exists kind text not null default 'chat';
alter table public.robby_messages drop constraint if exists robby_messages_kind_check;
alter table public.robby_messages add constraint robby_messages_kind_check
  check (kind in ('chat', 'weekly_recap'));
