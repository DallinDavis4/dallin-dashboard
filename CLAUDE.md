@AGENTS.md

# Dallin's work dashboard ("Mission Control")

A live, single-owner work dashboard. Next.js 16 App Router (Cache Components on: no `dynamic` route config; use
`await connection()` and `<Suspense>`), React 19, Tailwind v4 (`@theme` in `src/app/globals.css`), motion, Supabase
(Postgres + Realtime broadcast), deployed on Vercel from `main`.

## How it fits together
- Data is four tables: `cards`, `activity` (the comms feed), `metrics`, `agents`. Types in `src/lib/types.ts`.
- All writes go through the `Store` in `src/lib/store/` (Supabase in production, in-memory demo mode locally).
- A database trigger broadcasts every change to the page; `src/hooks/useLiveDashboard.ts` applies them live.
- A "section" is just the `section` field on cards: a new section with ordinary cards needs no code. Only build new
  UI when the request needs something cards can't show (a table, a chart layout, a new panel).
- Card `data` fields the UI understands: `value`, `unit`, `delta`, `metric` (sparkline from `metrics`), `progress`
  (0-1), `items` (list of strings). Extend `src/components/dashboard/CardTile.tsx` for new card kinds.
- Agents write through `/api/mcp` and `/api/ingest` with bearer tokens (`src/lib/agents/`). Jarvis, the voice
  agent, writes through `/api/voice/action` under the owner's session (`src/components/voice/VoiceDock.tsx`).
- Trading: Alpaca via `src/lib/alpaca.ts` (server only), routes under `/api/trading`, UI in `src/components/trading/`.
  Every order and cancel goes through `OrderConfirm` (a human tap); Jarvis can only stage them. Never add a path that
  sends an order without that tap, and never raise or bypass the per-order limit or the paper/live switch.
- Trade research and ideas follow `TRADING_PLAYBOOK.md` (strategy rules, research discipline, backtest results).
- Build crew (you, in GitHub Actions): `.github/workflows/build-crew.yml`, `src/lib/build-crew/`.

## Rules
- Keep the look: dark space HUD, `glass` + `hud` panels, `label` captions, Orbitron display font, cyan/violet accents.
  Check that it works on a phone (single column below `md`) and on a wide screen (three columns at `xl`).
- Never weaken auth or security: the owner check (`requireOwner`, `ALLOWED_EMAIL`), RLS, token hashing, input
  validation with zod. Never add secrets to code; new keys go in Vercel env vars, documented in `.env.example`.
- Don't add paid services or new third-party accounts. If a request needs one (e.g. a broker API key), build what
  you can with placeholder data and say in the summary what Dallin needs to provide.
- New cards (e.g. a new section's starting cards) are data, not code: list them in `.build-crew/cards.json` as an
  array of `{ key, title, section, status, body, data }`. They are added automatically when Dallin ships the build
  (existing cards are never overwritten). Never seed cards with a migration.
- Schema changes only: add a migration in `supabase/migrations/`; it is not applied automatically, so say so.
- Before finishing: `npm run typecheck`, `npm run lint`, `npm run build` must pass.
