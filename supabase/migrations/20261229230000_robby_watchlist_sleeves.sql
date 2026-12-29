-- Robby's shared research watchlist and per-account sleeve mix.
-- Apply in the Supabase SQL editor. Deploy does not apply this file.
-- The browser can read as the owner. Writes go through the Robby bearer routes
-- using the service role.

create table public.robby_watchlist (
  id text primary key default 'shared' check (id = 'shared'),
  as_of timestamptz not null,
  entries jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint robby_watchlist_entries_array check (jsonb_typeof(entries) = 'array'),
  constraint robby_watchlist_size check (octet_length(entries::text) < 500000)
);

create table public.robby_sleeve_mix (
  account text primary key check (account in ('100k', '1k')),
  as_of timestamptz not null,
  note text check (note is null or char_length(note) between 1 and 280),
  sleeves jsonb not null,
  updated_at timestamptz not null default now(),
  constraint robby_sleeve_mix_array check (jsonb_typeof(sleeves) = 'array'),
  constraint robby_sleeve_mix_size check (octet_length(sleeves::text) < 20000)
);

alter table public.robby_watchlist enable row level security;
alter table public.robby_sleeve_mix enable row level security;

create policy "owner reads robby watchlist"
  on public.robby_watchlist for select to authenticated
  using ((select public.is_dashboard_owner()));

create policy "owner reads robby sleeve mix"
  on public.robby_sleeve_mix for select to authenticated
  using ((select public.is_dashboard_owner()));

revoke all on public.robby_watchlist, public.robby_sleeve_mix from anon, authenticated;
grant select on public.robby_watchlist, public.robby_sleeve_mix to authenticated;
grant select, insert, update, delete on public.robby_watchlist, public.robby_sleeve_mix to service_role;
