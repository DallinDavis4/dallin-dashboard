-- Lets Robby record autonomous paper orders as idea rows with source 'auto'.
-- Apply in the Supabase SQL editor. Deploy does not apply this file.
-- The Alpaca paper migration (20261213120000_alpaca_paper.sql) must already be applied.

alter table public.robby_ideas drop constraint if exists robby_ideas_source_check;
alter table public.robby_ideas add constraint robby_ideas_source_check
  check (source in ('robby', 'chat', 'auto'));
