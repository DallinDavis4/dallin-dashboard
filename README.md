# Mission Control: live work dashboard

A personal live dashboard: Next.js 16 (App Router) on Vercel, Supabase Postgres + Realtime, and one locked-down MCP endpoint that agents write through.

![Dashboard](docs/screenshots/dashboard.png)

```
agents (Claude Duet, Claude Code, ElevenLabs) ──MCP──▶ /api/mcp ─┐
bots that can't speak MCP (Grok)    ──HTTP POST──▶ /api/ingest ─┤ token check + per-agent grants
                                                                 ▼
                                                    Supabase Postgres (service role, server only)
                                                                 │ triggers → realtime.send()
                                                                 ▼
                               private 'dashboard' broadcast channel ──▶ the open page (owner only)
```

## Run it now (no accounts needed)

```bash
npm install
npm run dev        # http://localhost:3000
```

With no Supabase keys the app runs in **demo mode**: in-memory placeholder data, no sign-in, and a local SSE stream standing in for Realtime. A "DEMO DATA" badge shows in the status bar. Demo mode is refused when `NODE_ENV=production`.

Demo agent tokens (local only):

| Token | Agent | Can write |
| --- | --- | --- |
| `dev-token-duet-local` | duet | cards, activity, metrics, agents |
| `dev-token-grok-local` | grok-news | activity, metrics, agents |
| `dev-token-voice-local` | voice | nothing (read-only `get_snapshot`) |

Try a live update with the page open:

```bash
curl -X POST localhost:3000/api/ingest \
  -H "Authorization: Bearer dev-token-grok-local" -H "Content-Type: application/json" \
  -d '{"title":"Hello from a bot","kind":"alert","card_key":"news-watch"}'
```

Or connect the MCP Inspector (`npx @modelcontextprotocol/inspector`) to `http://localhost:3000/api/mcp`, transport Streamable HTTP, header `Authorization: Bearer dev-token-duet-local`.

## Agent endpoints

**`/api/mcp`** (MCP, Streamable HTTP, `mcp-handler` v2 + `withMcpAuth({ required: true })`)

| Tool | Does | Needs grant |
| --- | --- | --- |
| `get_snapshot` | Every card, the last 20 activity items, agents online | none |
| `upsert_card` | Create/update one card by `key`; `data` is merged | `cards` |
| `post_activity` | Add one item to the live feed | `activity` |
| `record_metric` | Add one reading to a metric (sparklines) | `metrics` |
| `set_agent_status` | Mark the calling agent busy / idle / down | `agents` |

**`POST /api/ingest`** — same token check. Body is `{ "type": "activity" | "card" | "metric" | "status", ...fields }`; `type` defaults to `activity`.

Security model:
- One token per agent. Only a SHA-256 hash is stored; revoke or rotate one agent without touching the rest.
- Every write is checked against the agent's `can_write` list before it reaches the database.
- All writes use the service role key on the server. The browser can only read, and only as the owner (RLS).
- Inputs are validated with zod (slugs, lengths, http(s)-only links); internal errors are never echoed to agents.

Card `data` fields the UI understands: `value` (number, counts up on change), `unit`, `delta`, `metric` (slug → sparkline), `progress` (0–1), `items` (list of strings).

## Going live (needs your accounts — not done yet)

1. Create a Supabase project (free tier) named `dashboard`.
2. Review and apply every file in `supabase/migrations/`, in order (SQL editor, `supabase db push`, or the Supabase MCP server). The Robby migration is not applied by deploy. Robby's external API is documented in `docs/robby-api.md`. Then:
   ```sql
   insert into public.dashboard_owner (email) values ('<your email>');
   ```
3. Copy `.env.example` to `.env.local` and fill in the keys.
4. Create agent tokens (printed once):
   ```bash
   npm run agent:create -- duet --write cards,activity,metrics,agents
   npm run agent:create -- grok-news --write activity,metrics,agents
   npm run agent:create -- voice
   npm run agent:create -- duet --rotate     # new token, old one stops working
   npm run agent:create -- duet --revoke
   ```
5. In Supabase Auth: set the Site URL / redirect URL to your app's `/auth/callback`, sign in once, then turn off new sign-ups.
6. Push to GitHub, import into Vercel, add the env vars, deploy.
7. Add `https://<your-app>.vercel.app/api/mcp` as a custom connector in Claude with an `authorization: Bearer <token>` header.

## Layout

```
src/app/page.tsx                 dashboard (server snapshot → live client)
src/app/api/mcp/route.ts         MCP server for agents
src/app/api/ingest/route.ts      plain HTTP door for bots
src/app/api/snapshot/route.ts    owner-only resync after reconnect
src/app/login, src/app/auth/*    magic link limited to ALLOWED_EMAIL
src/proxy.ts                     session refresh + redirect to /login (Next 16's middleware)
src/lib/store/                   data layer: supabase.ts (real) and memory.ts (demo)
src/lib/agents/                  token auth, grants, zod schemas, write actions
src/hooks/useLiveDashboard.ts    applies Realtime broadcasts to the page state
src/components/dashboard/        status bar, section rail, cards, comms feed, starfield
supabase/migrations/             tables, RLS, broadcast triggers
scripts/create-agent.mjs         issue / rotate / revoke agent tokens
```
