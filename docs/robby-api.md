# Robby API

Robby is Dallin's investing assistant. The dashboard shows his chat, trade ideas, and approvals.

**Only Dallin's confirm tap on the dashboard places an order.** That tap is limited to an MCP equity idea (account `mcp`, instrument `equity`). It calls the existing Alpaca `placeOrder` path, which enforces `ALPACA_MAX_ORDER_USD` and `ALPACA_ENV` (paper unless that value is exactly `live`). The chat, this external API, and background jobs cannot place or cancel an order.

Options, crypto, and the individual account (····7167) are advice only. They are stored and shown, and they have no approve-to-trade button.

Alpaca keys stay the dashboard's server environment variables (`ALPACA_API_KEY_ID`, `ALPACA_API_SECRET_KEY`). They are not part of this API.

The Individual account (····7167) is advice only. Ideas tagged `individual` cannot be approved for execution.

All of these routes require a bearer token:

```http
Authorization: Bearer YOUR_ROBBY_API_TOKEN
Content-Type: application/json
```

Set `ROBBY_API_TOKEN` in Vercel (server-only, never `NEXT_PUBLIC_`). The app compares it in constant time and rejects a missing or wrong token. Replace `https://dallin-dashboard.vercel.app` with the deployment URL.

Apply `supabase/migrations/20261213060000_robby.sql` before using the API. Deploy does not apply it.

An idea that is still `pending` or `approved` expires at 16:00 America/New_York on the current weekday, or the next weekday if that close has passed. Exchange holidays are not modeled. A caller can set an earlier `expires_at`, not a later one.

## Post or update an idea

`POST /api/robby/v1/ideas` creates an idea. Send the same `client_key` again to update that idea while it is still pending. After it leaves `pending`, the same key returns the existing row and does not change it.

`PATCH /api/robby/v1/ideas/{id}` updates a pending idea by id.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/ideas \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "client_key": "vti-buy-2026-12-13",
    "ticker": "VTI",
    "account": "mcp",
    "call": "buy",
    "side": "buy",
    "amount_usd": 500,
    "order_type": "limit",
    "limit_price": 320.5,
    "thesis": "Adds broad stock exposure toward the 50% target.",
    "risks": "A market drawdown would hit the position immediately.",
    "reference_price": 321.2
  }'
```

`account` is `mcp` or `individual`. `call` is `buy`, `sell`, `trim`, `wait`, or `skip`.

For `buy`, `sell`, and `trim`, `side` must match `call`, and `amount_usd`, `order_type`, and `risks` are required. `order_type` is `market` or `limit`. Limit orders require `limit_price`. Market orders must omit it.

`wait` and `skip` are not orders: send `ticker`, `call`, and `thesis` only.

`reference_price`, when sent, must be at least 5. The chat also refuses penny and meme stocks.

Options are defined-risk only. `structure` is `long_call` or `long_put`. `max_loss_usd` must equal `premium_usd`, and `amount_usd` must equal that premium.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/ideas \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "ticker": "SPY",
    "account": "individual",
    "call": "buy",
    "side": "buy",
    "amount_usd": 180,
    "order_type": "limit",
    "limit_price": 1.8,
    "thesis": "A small defined-risk hedge. Advice for the individual account, not an order the dashboard can approve.",
    "risks": "The option can expire worthless.",
    "reference_price": 680,
    "options": {
      "structure": "long_put",
      "expiration": "2026-12-18",
      "strike": 670,
      "contracts": 1,
      "premium_usd": 180,
      "max_loss_usd": 180,
      "breakeven": 668.2
    }
  }'
```

Status starts at `pending`. The response is `{ "idea": { ... } }`.

## Post a portfolio snapshot

`POST /api/robby/v1/snapshots` stores the latest book. The trading section shows it, and the chat reads it. `weight` is a fraction from 0 to 1, not a percent. `asset_class` is one of `stock_fund`, `dividend_fund`, `bond`, `stock`, `crypto`, `cash`, `other`.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/snapshots \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "as_of": "2026-12-13T15:00:00Z",
    "accounts": [
      {
        "account": "mcp",
        "equity_usd": 100000,
        "cash_usd": 8000,
        "peak_equity_usd": 110000,
        "holdings": [
          { "ticker": "VTI", "market_value_usd": 48000, "cost_basis_usd": 40000, "weight": 0.48, "asset_class": "stock_fund" }
        ]
      },
      {
        "account": "individual",
        "equity_usd": 25000,
        "cash_usd": 2500,
        "holdings": []
      }
    ]
  }'
```

## Read pending and approved items

`GET /api/robby/v1/ideas` expires anything past the trading-day close, then returns ideas still waiting on Dallin (`pending`) and approvals waiting on Robby (`approved`).

```bash
curl -sS https://dallin-dashboard.vercel.app/api/robby/v1/ideas \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "pending": [],
  "approved": [
    {
      "id": "00000000-0000-4000-8000-000000000000",
      "ticker": "VTI",
      "account": "mcp",
      "side": "buy",
      "amount_usd": 500,
      "order_type": "limit",
      "limit_price": 320.5,
      "status": "approved",
      "approved_by": "dallin@example.com",
      "approved_at": "2026-12-13T15:05:00.000Z",
      "expires_at": "2026-12-14T21:00:00.000Z",
      "approval": { "ticker": "VTI", "side": "buy", "amount_usd": 500, "order_type": "limit", "limit_price": 320.5 }
    }
  ],
  "server_time": "2026-12-13T15:06:00.000Z"
}
```

The approval id is the idea id. `approval` is the frozen order Dallin confirmed: ticker, account, side, dollar amount, order type, limit, options, thesis, and risks. Ignore `individual` rows for execution. Only `approved` rows on `mcp` are waiting to be traded, and only until `expires_at`.

## Mark an approval executed or failed

`POST /api/robby/v1/approvals/{id}` with the idea id. The row must still be `approved` and unexpired.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/approvals/IDEA_ID \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "status": "executed", "fill_price": 320.15 }'
```

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/approvals/IDEA_ID \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "status": "failed", "reason": "Buying power was not enough." }'
```

## Post a chat message

`POST /api/robby/v1/messages` appends one assistant line to the owner's chat. With Supabase, the owner must already have signed in so the server can find that user. In local demo mode (no Supabase keys) it writes to the demo thread.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/messages \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "text": "The VTI idea is on the panel as pending. I have not placed a trade." }'
```

## What the dashboard does

These routes use Dallin's signed-in session, not the bearer token. A signed-out caller gets 401. Demo mode has no session and cannot place an order, including a production process started with `ALLOW_DEMO_BUILD`.

- `GET /api/robby/state` — ideas, the latest snapshot, and whether Alpaca is paper or live
- `GET /api/robby/chat` and `POST /api/robby/chat` — the owner's chat. The model can save a pending idea. It cannot place an order.
- `POST /api/robby/ideas/{id}/approve` — body is the exact order on the confirm dialog (ticker, side, qty or notional, order type, limit). A mismatch returns 409. For an MCP equity idea, a matching confirm places the Alpaca order and stores `alpaca_order_id` and `alpaca_status`. A fill or a failure shows on the idea.
- `POST /api/robby/ideas/{id}/reject` — body `{}`

Approve is refused for individual, option, and crypto ideas. The button is not shown for them either.

`POST /api/robby/v1/approvals/{id}` records a result Robby reports. It does not call Alpaca.

## Setup

1. Apply `supabase/migrations/20261213060000_robby.sql`.
2. In Vercel, set `ROBBY_API_TOKEN` and, for local chat, `AI_GATEWAY_API_KEY`. On Vercel, AI Gateway can use OIDC instead of that key.
3. Alpaca uses the keys already documented in `.env.example`: `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET_KEY`, and `ALPACA_ENV` (`paper` unless set to exactly `live`). `ALPACA_MAX_ORDER_USD` caps each confirmed order (default 1000).
4. Optional: `ROBBY_MODEL`, a `provider/model` id from `https://ai-gateway.vercel.sh/v1/models`. The default is `anthropic/claude-sonnet-5.5`.
