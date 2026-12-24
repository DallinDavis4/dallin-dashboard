-- Retire the $2k Alpaca paper ledger. The dashboard now keeps only the $100k
-- book (alpaca_paper) and the $1k book (alpaca_paper_1k).
-- Apply this in the Supabase SQL editor. Deploy does not apply it.
-- Any leftover alpaca_paper_2k ideas are removed first so the tighter check can apply.
-- MCP and Individual stay advice.

delete from public.robby_ideas
where account = 'alpaca_paper_2k';

alter table public.robby_ideas drop constraint if exists robby_ideas_account_check;
alter table public.robby_ideas add constraint robby_ideas_account_check
  check (account in ('mcp', 'individual', 'alpaca_paper', 'alpaca_paper_1k'));

alter table public.robby_ideas drop constraint if exists robby_ideas_advice_only;
alter table public.robby_ideas add constraint robby_ideas_advice_only
  check (
    account in ('alpaca_paper', 'alpaca_paper_1k')
    or status in ('pending', 'rejected', 'expired')
  );
