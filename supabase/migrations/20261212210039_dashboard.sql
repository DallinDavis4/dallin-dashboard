-- Live work dashboard: tables, row level security and realtime broadcast.
-- Review before applying. Nothing in the browser can write; agents write through
-- the app's /api/mcp and /api/ingest endpoints using the service role key.

-- ---------------------------------------------------------------------------
-- Owner: the one account allowed to read. Insert your email once after applying:
--   insert into public.dashboard_owner (email) values ('you@example.com');
-- ---------------------------------------------------------------------------
create table public.dashboard_owner (
  email text primary key check (email = lower(email))
);
alter table public.dashboard_owner enable row level security;
-- No policies: only the service role and SQL editor can see or change it.

create or replace function public.is_dashboard_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.dashboard_owner o
    where o.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_dashboard_owner() from public, anon;
grant execute on function public.is_dashboard_owner() to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.cards (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  title text not null,
  section text not null default 'General',
  status text not null default 'ok' check (status in ('ok','active','attention','alert','idle','done')),
  body text,
  data jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null,
  agent text,
  kind text not null default 'update' check (kind in ('update','alert','done')),
  title text not null,
  body text,
  link text,
  card_key text references public.cards (key) on update cascade on delete set null
);
create index activity_created_at_idx on public.activity (created_at desc);

create table public.metrics (
  id uuid primary key default gen_random_uuid(),
  metric text not null,
  value double precision not null,
  unit text,
  recorded_at timestamptz not null default now(),
  source text
);
create index metrics_metric_time_idx on public.metrics (metric, recorded_at desc);

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  token_hash text not null unique,             -- sha256 hex of the token; the token itself is never stored
  can_write text[] not null default '{}' check (can_write <@ array['cards','activity','metrics','agents']),
  status text not null default 'idle' check (status in ('busy','idle','down')),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row level security: the owner can read; nobody can write from the browser.
-- ---------------------------------------------------------------------------
alter table public.cards enable row level security;
alter table public.activity enable row level security;
alter table public.metrics enable row level security;
alter table public.agents enable row level security;

create policy "owner reads cards" on public.cards for select to authenticated using (public.is_dashboard_owner());
create policy "owner reads activity" on public.activity for select to authenticated using (public.is_dashboard_owner());
create policy "owner reads metrics" on public.metrics for select to authenticated using (public.is_dashboard_owner());
create policy "owner reads agents" on public.agents for select to authenticated using (public.is_dashboard_owner());

-- Belt and braces: browser roles get no write privileges at all,
-- and token_hash is not readable even by the owner.
revoke insert, update, delete, truncate on public.cards, public.activity, public.metrics, public.agents from anon, authenticated;
revoke all on public.agents, public.dashboard_owner from anon, authenticated;
grant select (name, status, last_seen_at, revoked_at) on public.agents to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: broadcast every change on a private 'dashboard' topic.
-- Payload: { table, operation, record, old_record }. Agents never include token_hash.
-- ---------------------------------------------------------------------------
create or replace function public.broadcast_dashboard_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  old_rec jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
begin
  if tg_table_name = 'agents' then
    rec := rec - 'token_hash' - 'can_write' - 'id';
    old_rec := old_rec - 'token_hash' - 'can_write' - 'id';
  end if;
  perform realtime.send(
    jsonb_build_object('table', tg_table_name, 'operation', tg_op, 'record', rec, 'old_record', old_rec),
    'change',      -- event
    'dashboard',   -- topic
    true           -- private
  );
  return null;
end;
$$;

create trigger cards_broadcast after insert or update or delete on public.cards
  for each row execute function public.broadcast_dashboard_change();
create trigger activity_broadcast after insert or update or delete on public.activity
  for each row execute function public.broadcast_dashboard_change();
create trigger metrics_broadcast after insert on public.metrics
  for each row execute function public.broadcast_dashboard_change();
create trigger agents_broadcast after insert or update or delete on public.agents
  for each row execute function public.broadcast_dashboard_change();

-- Only the owner may listen on the private 'dashboard' topic.
create policy "owner receives dashboard broadcasts"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.topic() = 'dashboard'
    and realtime.messages.extension = 'broadcast'
    and public.is_dashboard_owner()
  );
