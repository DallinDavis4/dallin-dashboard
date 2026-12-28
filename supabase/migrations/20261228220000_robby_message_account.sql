-- Tag a Robby chat line with the account tab it belongs to.
-- alpaca_paper and alpaca_paper_1k show on the Alpaca tab.
-- mcp and individual show on the Robinhood tab.
-- A null account stays in the general chat thread.
-- Apply this in the Supabase SQL editor. Deploy does not apply it.

alter table public.robby_messages add column if not exists account text;

alter table public.robby_messages drop constraint if exists robby_messages_account_check;
alter table public.robby_messages add constraint robby_messages_account_check
  check (account is null or account in ('mcp', 'individual', 'alpaca_paper', 'alpaca_paper_1k'));

create index if not exists robby_messages_user_account_created_idx
  on public.robby_messages (user_key, account, created_at desc);
