-- Robby: trade ideas, approvals, chat, and portfolio snapshots.
-- Apply in the Supabase SQL editor after the earlier dashboard migrations.
-- Deploy does not apply this file.
-- The browser can read as the owner. Writes go through the app's server routes
-- (the owner's session, or Robby's bearer token) using the service role.

create table public.robby_ideas (
  id uuid primary key default gen_random_uuid(),
  client_key text unique,
  source text not null default 'robby' check (source in ('robby', 'chat')),
  ticker text not null check (ticker ~ '^[A-Z][A-Z0-9.-]{0,14}$'),
  account text not null check (account in ('mcp', 'individual')),
  instrument text not null default 'equity' check (instrument in ('equity', 'option', 'crypto')),
  call text not null check (call in ('buy', 'sell', 'trim', 'wait', 'skip')),
  side text check (side is null or side in ('buy', 'sell', 'trim')),
  amount_usd numeric(14, 2) check (amount_usd is null or amount_usd > 0),
  order_type text check (order_type is null or order_type in ('market', 'limit')),
  limit_price numeric(14, 4) check (limit_price is null or limit_price > 0),
  thesis text not null check (char_length(thesis) between 1 and 2000),
  risks text check (risks is null or char_length(risks) between 1 and 2000),
  options jsonb,
  reference_price numeric(14, 4) check (reference_price is null or reference_price >= 5),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'executed', 'failed', 'expired')),
  expires_at timestamptz not null,
  approval jsonb,
  approved_by text,
  approved_at timestamptz,
  rejected_by text,
  rejected_at timestamptz,
  executed_at timestamptz,
  fill_price numeric(14, 4) check (fill_price is null or fill_price > 0),
  failure_reason text check (failure_reason is null or char_length(failure_reason) between 1 and 500),
  reported_at timestamptz,
  alpaca_order_id text,
  alpaca_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint robby_ideas_order_shape check (
    (order_type = 'limit' and limit_price is not null)
    or (order_type = 'market' and limit_price is null)
    or (order_type is null and limit_price is null)
  ),
  constraint robby_ideas_advice_only check (
    (account = 'mcp' and instrument = 'equity')
    or status in ('pending', 'rejected', 'expired')
  ),
  constraint robby_ideas_executed_fill check (
    status <> 'executed' or fill_price is not null
  ),
  constraint robby_ideas_failed_reason check (
    status <> 'failed' or failure_reason is not null
  ),
  constraint robby_ideas_approved_actor check (
    status not in ('approved', 'executed', 'failed') or (approved_by is not null and approved_at is not null)
  ),
  constraint robby_ideas_rejected_actor check (
    status <> 'rejected' or (rejected_by is not null and rejected_at is not null)
  )
);

create index robby_ideas_created_idx on public.robby_ideas (created_at desc);
create index robby_ideas_open_idx on public.robby_ideas (expires_at) where status in ('pending', 'approved');

create table public.robby_messages (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,80}$'),
  user_key text not null,
  role text not null check (role in ('user', 'assistant')),
  body text not null check (char_length(body) between 1 and 8000),
  created_at timestamptz not null default now()
);

create index robby_messages_user_created_idx on public.robby_messages (user_key, created_at desc);

create table public.robby_snapshots (
  id uuid primary key default gen_random_uuid(),
  as_of timestamptz not null,
  accounts jsonb not null,
  created_at timestamptz not null default now()
);

create index robby_snapshots_created_idx on public.robby_snapshots (created_at desc);

alter table public.robby_ideas enable row level security;
alter table public.robby_messages enable row level security;
alter table public.robby_snapshots enable row level security;

create policy "owner reads robby ideas"
  on public.robby_ideas for select to authenticated
  using (public.is_dashboard_owner());

create policy "owner reads robby messages"
  on public.robby_messages for select to authenticated
  using (public.is_dashboard_owner());

create policy "owner reads robby snapshots"
  on public.robby_snapshots for select to authenticated
  using (public.is_dashboard_owner());

revoke all on public.robby_ideas, public.robby_messages, public.robby_snapshots from anon, authenticated;
grant select on public.robby_ideas, public.robby_messages, public.robby_snapshots to authenticated;
grant select, insert, update, delete on public.robby_ideas, public.robby_messages, public.robby_snapshots to service_role;
