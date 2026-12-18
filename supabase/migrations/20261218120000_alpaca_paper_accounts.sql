-- Separate ledgers for the $2,000 and $1,000 Alpaca paper accounts.
-- alpaca_paper stays the original $100k book. Existing rows are not rewritten.
-- MCP and Individual stay advice: they still cannot be approved or executed.
-- Apply this in the Supabase SQL editor. Deploy does not apply it.
-- robby_messages has no account column. Chat stays on the Robinhood advice tab.

alter table public.robby_ideas drop constraint if exists robby_ideas_account_check;
alter table public.robby_ideas add constraint robby_ideas_account_check
  check (account in ('mcp', 'individual', 'alpaca_paper', 'alpaca_paper_2k', 'alpaca_paper_1k'));

alter table public.robby_ideas drop constraint if exists robby_ideas_advice_only;
alter table public.robby_ideas add constraint robby_ideas_advice_only
  check (
    account in ('alpaca_paper', 'alpaca_paper_2k', 'alpaca_paper_1k')
    or status in ('pending', 'rejected', 'expired')
  );
