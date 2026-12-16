-- Alpha Vantage response cache and the free-tier daily counter.
-- Apply in the Supabase SQL editor. Deploy does not apply this file.
-- The browser can read as the owner. Writes go through server routes with the service role.
-- The API key is never stored here.

create table public.alpha_vantage_cache (
  cache_key text primary key check (char_length(cache_key) between 1 and 400),
  fn text not null check (fn in (
    'GLOBAL_QUOTE',
    'OVERVIEW',
    'EARNINGS',
    'EARNINGS_CALENDAR',
    'NEWS_SENTIMENT',
    'TOP_GAINERS_LOSERS',
    'TIME_SERIES_DAILY'
  )),
  params jsonb not null default '{}'::jsonb,
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  retry_after timestamptz,
  note text check (note is null or note in ('rate_limited', 'daily_limit', 'upstream', 'pace')),
  constraint alpha_vantage_cache_payload_size check (octet_length(payload::text) < 500000)
);

create table public.alpha_vantage_usage (
  day date primary key,
  requests integer not null default 0 check (requests >= 0),
  last_request_at timestamptz,
  cooldown_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.alpha_vantage_cache enable row level security;
alter table public.alpha_vantage_usage enable row level security;

create policy "owner reads alpha vantage cache"
  on public.alpha_vantage_cache for select to authenticated
  using ((select public.is_dashboard_owner()));

create policy "owner reads alpha vantage usage"
  on public.alpha_vantage_usage for select to authenticated
  using ((select public.is_dashboard_owner()));

revoke all on public.alpha_vantage_cache, public.alpha_vantage_usage from anon, authenticated;
grant select on public.alpha_vantage_cache, public.alpha_vantage_usage to authenticated;
grant select, insert, update, delete on public.alpha_vantage_cache, public.alpha_vantage_usage to service_role;

-- One outbound call per successful reserve. Refuses when the UTC day is at the limit,
-- when a rate-limit cooldown is still open, or when the last call was inside the gap.
create or replace function public.alpha_vantage_reserve(p_limit integer, p_gap_ms integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day date := (pg_catalog.timezone('utc', pg_catalog.now()))::date;
  v_used integer;
  v_last timestamptz;
  v_cool timestamptz;
  v_wait_ms integer;
  v_gap interval;
begin
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'bad limit';
  end if;
  if p_gap_ms is null or p_gap_ms < 0 or p_gap_ms > 60000 then
    raise exception 'bad gap';
  end if;

  insert into public.alpha_vantage_usage as u (day, requests)
  values (v_day, 0)
  on conflict (day) do nothing;

  select u.requests, u.last_request_at, u.cooldown_until
    into v_used, v_last, v_cool
  from public.alpha_vantage_usage as u
  where u.day = v_day
  for update;

  if v_used >= p_limit then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily', 'used', v_used, 'wait_ms', 0);
  end if;

  if v_cool is not null and v_cool > pg_catalog.now() then
    -- extract() and greatest() are SQL syntax. Schema-qualifying either one is rejected.
    v_wait_ms := pg_catalog.ceil(extract(epoch from (v_cool - pg_catalog.now())) * 1000)::integer;
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'cooldown', 'used', v_used, 'wait_ms', greatest(v_wait_ms, 0));
  end if;

  v_gap := p_gap_ms::numeric * interval '1 millisecond';
  if v_last is not null and v_last > pg_catalog.now() - v_gap then
    v_wait_ms := pg_catalog.ceil(extract(epoch from (v_last + v_gap - pg_catalog.now())) * 1000)::integer;
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'pace', 'used', v_used, 'wait_ms', greatest(v_wait_ms, 0));
  end if;

  update public.alpha_vantage_usage
  set requests = requests + 1,
      last_request_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where day = v_day
  returning requests into v_used;

  return pg_catalog.jsonb_build_object('ok', true, 'used', v_used, 'wait_ms', 0);
end;
$$;

revoke all on function public.alpha_vantage_reserve(integer, integer) from public, anon, authenticated;
grant execute on function public.alpha_vantage_reserve(integer, integer) to service_role;
