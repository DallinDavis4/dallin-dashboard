-- Allow the extra Alpha Vantage research functions in the existing cache.
-- Apply in the Supabase SQL editor. Deploy does not apply this file.
-- Existing rows stay valid. The daily counter and RLS policies are unchanged.

alter table public.alpha_vantage_cache
  drop constraint if exists alpha_vantage_cache_fn_check;

alter table public.alpha_vantage_cache
  add constraint alpha_vantage_cache_fn_check check (fn in (
    'GLOBAL_QUOTE',
    'OVERVIEW',
    'EARNINGS',
    'EARNINGS_CALENDAR',
    'NEWS_SENTIMENT',
    'TOP_GAINERS_LOSERS',
    'TIME_SERIES_DAILY',
    'RSI',
    'SMA',
    'EMA',
    'BBANDS',
    'ATR',
    'INSIDER_TRANSACTIONS',
    'INSTITUTIONAL_HOLDINGS',
    'CONGRESS_TRADES',
    'EARNINGS_ESTIMATES',
    'EARNINGS_CALL_TRANSCRIPT',
    'TREASURY_YIELD',
    'FEDERAL_FUNDS_RATE',
    'CPI',
    'UNEMPLOYMENT',
    'REAL_GDP',
    'REALTIME_PUT_CALL_RATIO',
    'REALTIME_VOLUME_OPEN_INTEREST_RATIO'
  ));
