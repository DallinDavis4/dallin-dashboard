# Robby API

Robby is Dallin's investing assistant. The dashboard shows his trade ideas and approvals. The `/api/robby/chat` route stays available; the Trading tabs no longer mount the Ask Robby chatbox.

Keep "mcp" (····6077) and "individual" (····7167) as advice only. Those are the Robinhood accounts. The dashboard never sends them to Alpaca. Pending ideas that were tagged `mcp` before this change stay pending and cannot be confirmed. Repost them with `"account": "alpaca_paper"` if they should trade. Ideas that already have an Alpaca order id are moved to `alpaca_paper` by the migration so the recorded order is not orphaned.

A confirm tap can send `alpaca_paper` (the original $100k book) or `alpaca_paper_1k`. MCP and Individual cannot be confirmed. The $100k destination is still controlled by `ALPACA_ENV`: paper unless that value is exactly `live`. Its paper orders use `ALPACA_PAPER_MAX_ORDER_USD` (default 5000). Live orders keep `ALPACA_MAX_ORDER_USD` (default 1000). The $1k book always uses `https://paper-api.alpaca.markets`. Its cap is `ALPACA_PAPER_1K_MAX_ORDER_USD` (default 250). An option's size is the per-share limit times 100 times the number of contracts. A sell or trim larger than the open long position is refused, so a confirm cannot open a short.

Alpaca keys stay the dashboard's server environment variables. The $100k book uses `ALPACA_API_KEY_ID` and `ALPACA_API_SECRET_KEY`. The $1k book uses `ALPACA_PAPER_1K_API_KEY_ID` and `ALPACA_PAPER_1K_API_SECRET_KEY`. They are not part of this API. Omit `account`, or pass `100k`, and the routes below keep using the $100k book. Pass `?account=1k` (or `"account": "1k"` in a POST body) to select the $1k book. If the query and the body both set it, they must match. Apply `supabase/migrations/20261218120000_alpaca_paper_accounts.sql` before saving `alpaca_paper_1k` ideas. Then apply `supabase/migrations/20261224170000_drop_alpaca_paper_2k.sql` so the ledger check no longer accepts the retired $2k book. Deploy does not apply either file.

The Individual account (····7167) is advice only. Ideas tagged `individual` cannot be approved for execution.

The chat API still accepts `desk: "alpaca"` and the selected paper book (`account`: `100k` or `1k`). The reply is grounded in that live book. A saved idea from that chat stays on `alpaca_paper` or `alpaca_paper_1k`. Chat still cannot place, cancel, or confirm an order.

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

Only `approved` rows on `alpaca_paper` are orders the dashboard has sent or is still working. They show on the Alpaca tab, next to the account and positions. `mcp` and `individual` rows stay on the Robinhood tab as advice. This API never places an order.

## Move an existing idea onto the Alpaca tab

A pending idea only shows up for confirmation after its `account` is `alpaca_paper`. Pending `mcp` ideas, including ones posted before that account existed, stay on the Robinhood tab and cannot be confirmed. Update one while it is still pending. This does not send an order.

The paper CSCO call `9ae9da4d-c0bb-4c5d-9431-3366d06bf209` (`CSCO270416C00110000`) moves with:

```bash
curl -sS -X PATCH https://dallin-dashboard.vercel.app/api/robby/v1/ideas/9ae9da4d-c0bb-4c5d-9431-3366d06bf209 \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "ticker": "CSCO",
    "account": "alpaca_paper",
    "instrument": "option",
    "call": "buy",
    "side": "buy",
    "order_type": "limit",
    "limit_price": 16.75,
    "contracts": 1,
    "occ_symbol": "CSCO270416C00110000",
    "amount_usd": 1675,
    "thesis": "Beginner long call, defined risk, far dated.",
    "risks": "The call can expire worthless. Max loss is the premium.",
    "options": {
      "structure": "long_call",
      "expiration": "2027-04-16",
      "strike": 110,
      "contracts": 1,
      "premium_usd": 1675,
      "max_loss_usd": 1675,
      "breakeven": 126.75
    }
  }'
```

If that row is already `alpaca_paper` and still pending, it already belongs on the Alpaca tab. Open Trading, choose Alpaca, and confirm it there. Replace the thesis and risks above if you want to keep the text already stored. A rejected or expired idea cannot be patched. Post a new `alpaca_paper` idea instead.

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

`POST /api/robby/v1/messages` appends one assistant line. With Supabase, the owner must already have signed in so the server can find that user. In local demo mode (no Supabase keys) it writes to the demo thread.

Send `account` to put the line on a trading tab. Omit it to keep the line in the general chat. The field was never renamed: `account` is the name to send.

| `account` | Where it shows |
| --- | --- |
| `alpaca_paper` or `100k` | Alpaca tab, $100k book |
| `alpaca_paper_1k` or `1k` | Alpaca tab, $1k book |
| `mcp` | Robinhood tab |
| `individual` | Robinhood tab |
| omitted | General chat only |

Alpaca notes never show on the Robinhood tab. A text-only body still returns 201.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/messages \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "text": "The VTI idea is on the panel as pending. I have not placed a trade." }'
```

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/messages \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "text": "Mon Dec 28 close: $100k paper book equity update.", "account": "alpaca_paper" }'
```

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/messages \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "text": "Mon Dec 28 close: $1k paper book equity update.", "account": "alpaca_paper_1k" }'
```

The response is `{ "message": { "id", "role", "body", "kind", "account", "created_at" } }` with HTTP 201. `account` is null when the post omitted it.

A weekly recap uses the same endpoint with `kind`. Include `account` so the recap stays on that book. An untagged recap still shows on the Alpaca $100k book as Winnings and learnings. Recaps are not mixed into the general chat transcript.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/messages \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "kind": "weekly_recap", "account": "alpaca_paper", "text": "Week of Dec 8: paper book up $42. Learned to keep the CSCO call defined-risk and not chase BTC." }'
```

Apply `supabase/migrations/20261228220000_robby_message_account.sql` before posting with `account`. Deploy does not apply it. Until that column exists, a post with `account` returns 409 and names the migration. Text-only posts keep working.


## Post an option idea

`account` is `alpaca_paper`. `occ_symbol` must match the underlying, expiration, strike, and call or put. `contracts` is an integer. `limit_price` is per share. Total premium, which is the max loss on a buy to open, is limit times 100 times contracts. A sell is sell-to-close only, and the confirm refuses it when it is larger than the long position.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/ideas \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "ticker": "CSCO",
    "account": "alpaca_paper",
    "instrument": "option",
    "call": "buy",
    "side": "buy",
    "order_type": "limit",
    "limit_price": 16.75,
    "contracts": 1,
    "occ_symbol": "CSCO270416C00110000",
    "amount_usd": 1675,
    "thesis": "Beginner long call, defined risk, far dated.",
    "risks": "The call can expire worthless. Max loss is the premium.",
    "options": {
      "structure": "long_call",
      "expiration": "2027-04-16",
      "strike": 110,
      "contracts": 1,
      "premium_usd": 1675,
      "max_loss_usd": 1675,
      "breakeven": 126.75
    }
  }'
```

## Post a crypto idea

Pairs look like `BTC/USD`. A market order is a dollar amount. A limit order sends `order_qty` and `limit_price`. The order is good-til-canceled. Alpaca rejects a day order for crypto, so the dashboard does not send one.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/ideas \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "ticker": "BTC/USD",
    "account": "alpaca_paper",
    "instrument": "crypto",
    "call": "buy",
    "side": "buy",
    "order_type": "market",
    "amount_usd": 250,
    "thesis": "Small paper crypto buy inside the sleeve.",
    "risks": "Crypto can drop fast. This is paper."
  }'
```

## Read the Alpaca account

`GET /api/robby/v1/alpaca` is bearer-token auth and read-only. It returns equity, cash, buying power, options approval and trading level, positions (stocks, crypto, and options, with unrealized P&L), and recent orders. It does not return API keys and it does not place an order. `mode` is `paper` unless `ALPACA_ENV` is exactly `live`.

```bash
curl -sS https://dallin-dashboard.vercel.app/api/robby/v1/alpaca \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "connected": true,
  "mode": "paper",
  "equity": 100000,
  "cash": 8000,
  "buying_power": 16000,
  "options_approved_level": 2,
  "options_trading_level": 2,
  "trading_blocked": false,
  "positions": [
    { "symbol": "VTI", "qty": 10, "side": "long", "market_value": 3200, "unrealized_pl": 40, "asset_class": "us_equity" }
  ],
  "orders": [
    {
      "id": "alpaca-order-uuid",
      "symbol": "SPY",
      "side": "sell",
      "type": "stop",
      "qty": 2,
      "stop_price": 680,
      "status": "new",
      "order_class": "bracket",
      "parent_order_id": "parent-order-uuid",
      "legs": []
    }
  ]
}
```

## Autonomous paper orders

Dallin approved Robby placing, canceling, and closing orders on the Alpaca **paper** account without a confirm tap. These routes still use the bearer token. They refuse the request unless every one of these is true:

- `ALPACA_ENV` is not `live`
- the Alpaca client host is exactly `https://paper-api.alpaca.markets`
- `ROBBY_AUTONOMOUS_PAPER` is not `off` (unset means on)
- the process is not demo mode

A live setting is refused even if the kill switch is on. There is no setting that sends these routes to the live API. Dashboard confirms are unchanged: a tap is still required for orders staged in the UI. `mcp` and `individual` ideas stay advice and are never sent.

Each order is stored as an `alpaca_paper` idea with `source` `auto`. The Alpaca tab labels it `Robby auto (paper)`. A working order stays `approved` until a fill syncs it to `executed`, or a reject or cancel sets `failed`. The idempotency key is Alpaca's `client_order_id`. Sending it again returns the same idea and does not place a second order.

The size cap is `ALPACA_PAPER_MAX_ORDER_USD` (default 5000). An option's size is the per-share limit times 100 times the contracts. A sell or close larger than the open long is refused, so these routes cannot open a short. Equity buys under $5 are refused. Options are one OCC symbol, buy to open or sell to close. Crypto pairs use `gtc`. Equity market and limit orders default to `time_in_force` `day`. Pass `"time_in_force": "day"` on a day trade, or `"gtc"` on a stop, stop-limit, trailing stop, bracket, or OTO. A simple market order stays day. Stops, brackets, and trailing stops are stock orders and paper only.

A sell stop, including the stop on a buy bracket or OTO, has to be at least $0.01 under the current price and, when the entry is a limit, under that limit too. A buy stop has to be at least $0.01 over the current price. Alpaca uses the same base-price rule.

`POST /api/robby/v1/alpaca/orders` with an `idea_id` and no symbol sends that pending `alpaca_paper` idea.

### Equity

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "vti-paper-2026-12-13",
    "instrument": "equity",
    "symbol": "VTI",
    "side": "buy",
    "type": "market",
    "notional": 500
  }'
```

```json
{
  "idea": { "account": "alpaca_paper", "source": "auto", "ticker": "VTI", "status": "approved", "thesis": "Robby auto (paper)" },
  "order": { "id": "alpaca-order-uuid", "status": "accepted", "symbol": "VTI", "side": "buy" },
  "replay": false
}
```

A limit buy can send `"type": "limit"`, `"qty": 0.5`, and `"limit_price": 320` instead of `notional`. Add `"time_in_force": "gtc"` to keep a limit working past today. The default is `day`.

### Day trade with a hard stop (bracket)

`order_class` `bracket` is the entry plus a take-profit and a stop. `oto` is the entry plus a stop and no take-profit. The entry `type` is `market` or `limit`. `qty` is shares. The stop is `stop_loss.stop_price`. An optional `stop_loss.limit_price` makes that leg a stop-limit and must be at or below the stop on a buy. These orders are refused on the live API.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "spy-bracket-2026-12-15",
    "instrument": "equity",
    "symbol": "SPY",
    "side": "buy",
    "type": "market",
    "qty": 2,
    "time_in_force": "day",
    "order_class": "bracket",
    "take_profit": { "limit_price": 700 },
    "stop_loss": { "stop_price": 680 },
    "thesis": "Day trade. Hard stop under the open."
  }'
```

The stored idea keeps `equity_order` with the stop, the take-profit, and `time_in_force`. With SPY at 690, the stop at 680 is valid and the take-profit at 700 is valid. A stop at 691 is rejected because it is not below the price.

OTO is the same body with `"order_class": "oto"` and no `take_profit`.

### Stop, stop-limit, and trailing stop

A sell stop closes a long. It cannot be larger than the open position.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "spy-stop-2026-12-15",
    "instrument": "equity",
    "symbol": "SPY",
    "side": "sell",
    "type": "stop",
    "qty": 2,
    "stop_price": 680,
    "time_in_force": "day"
  }'
```

`type` `stop_limit` also sends `limit_price`, at or below `stop_price` on a sell and at or above it on a buy. `type` `trailing_stop` sends `trail_price` or `trail_percent`, not both. Alpaca does not put a trailing stop inside a bracket. A trailing sell still has to leave the stop at least $0.01 under the current price.

### Crypto

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "btc-paper-2026-12-13",
    "instrument": "crypto",
    "symbol": "BTC/USD",
    "side": "buy",
    "type": "market",
    "notional": 250
  }'
```

The order uses `time_in_force` `gtc`.

### Option

One contract of `CSCO270416C00110000` at a $16.75 per-share limit is $1,675, under the $5,000 paper cap.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "csco-call-2026-12-13",
    "instrument": "option",
    "symbol": "CSCO270416C00110000",
    "side": "buy",
    "limit_price": 16.75,
    "contracts": 1
  }'
```

A sell of that contract is sell-to-close, and it is refused when the paper account does not already hold the long.

### Multi-leg options

`order_class` `mleg` is one Alpaca order with 2 to 4 option legs. `qty` is how many of the strategy to trade. `limit_price` is the net price of one unit: positive means you pay a debit, negative means you receive a credit. Each leg has `symbol`, `ratio_qty`, `side`, and `position_intent`. `ratio_qty` must be in simplest form. Every short leg must be covered inside the same order by a long of the same type that expires the same day or later. A naked short is rejected. The paper cap applies to max loss, not just the debit. The idea stores `options.legs`, the thesis, max loss, max profit, and breakevens. These orders are paper only.

Bull call spread (debit):

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "aapl-bull-call-2026-12-15",
    "order_class": "mleg",
    "qty": 1,
    "limit_price": 2.15,
    "thesis": "Bull call spread. Max loss is the debit.",
    "legs": [
      {"symbol": "AAPL270116C00190000", "ratio_qty": 1, "side": "buy", "position_intent": "buy_to_open"},
      {"symbol": "AAPL270116C00210000", "ratio_qty": 1, "side": "sell", "position_intent": "sell_to_open"}
    ]
  }'
```

Iron condor (credit, so the limit is negative):

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "aapl-iron-condor-2026-12-15",
    "order_class": "mleg",
    "qty": 1,
    "limit_price": -1.80,
    "thesis": "Iron condor. Defined risk on both wings.",
    "legs": [
      {"symbol": "AAPL270116P00190000", "ratio_qty": 1, "side": "buy", "position_intent": "buy_to_open"},
      {"symbol": "AAPL270116P00195000", "ratio_qty": 1, "side": "sell", "position_intent": "sell_to_open"},
      {"symbol": "AAPL270116C00205000", "ratio_qty": 1, "side": "sell", "position_intent": "sell_to_open"},
      {"symbol": "AAPL270116C00210000", "ratio_qty": 1, "side": "buy", "position_intent": "buy_to_open"}
    ]
  }'
```

Covered call. Alpaca cannot put shares in an mleg order, so this is one short call while the account already holds at least 100 shares per contract. Max loss is the shares marked to zero, minus the credit, and that amount has to sit under `ALPACA_PAPER_MAX_ORDER_USD`.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "aapl-covered-call-2026-12-15",
    "instrument": "option",
    "symbol": "AAPL270116C00200000",
    "side": "sell",
    "position_intent": "sell_to_open",
    "contracts": 1,
    "limit_price": 1.50,
    "thesis": "Covered call against shares already held."
  }'
```

Close the whole spread as one multi-leg order. Sides are the closing sides. Omit `position_intent` and the server sets sell_to_close and buy_to_close.

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/positions/close \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "idempotency_key": "close-aapl-bull-call",
    "qty": 1,
    "limit_price": 3.40,
    "legs": [
      {"symbol": "AAPL270116C00190000", "ratio_qty": 1, "side": "sell"},
      {"symbol": "AAPL270116C00210000", "ratio_qty": 1, "side": "buy"}
    ]
  }'
```

The response includes `risk` with `strategy`, `max_loss_usd`, `max_profit_usd`, and `breakevens`. `GET /api/robby/v1/alpaca` adds `strategies` grouping open legs. The Alpaca tab shows that group and still lists every raw contract.

### Cancel

```bash
curl -sS -X DELETE https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/orders/ALPACA_ORDER_UUID \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{ "idea": { "status": "failed", "alpaca_status": "canceled" }, "order": { "id": "ALPACA_ORDER_UUID", "status": "canceled" }, "replay": false }
```

### Close

```bash
curl -sS -X POST https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/positions/close \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "idempotency_key": "close-vti-2026-12-13", "symbol": "VTI" }'
```

Closing an option also needs `"limit_price"`. A close whose position value is over the paper cap is refused. Sell a smaller quantity with the orders route.

A stock or crypto close uses Alpaca's close-position endpoint (`DELETE /v2/positions/{symbol}`) after canceling child stops. That sells the exact available quantity, so a fractional share such as `35.799423229` is not rounded up to `35.79942323` and rejected as insufficient qty.

A close cancels open child stop orders on that symbol first, and the rest of their bracket or OTO group, so the shares are free to sell. A standalone stop, stop-limit, or trailing stop on the symbol is canceled too. A plain limit order with no parent is left in place. `GET /api/robby/v1/alpaca` asks Alpaca for nested orders, so open stops and child legs come back with `stop_price`, `trail_price`, `trail_percent`, `order_class`, `parent_order_id`, and `legs`.

## Alpaca market data

These routes are read-only proxies of Alpaca's Market Data API (`https://data.alpaca.markets`) plus the trading calendar. They use the same bearer token as the rest of this API. They use the paper-account keys already on the server (`ALPACA_API_KEY_ID` / `ALPACA_API_SECRET_KEY`, or the $1k pair when `account=1k`). They never return those keys, and they never place, cancel, or stage an order.

Each request makes **one** Alpaca call. Historical bars, option-chain snapshots, and corporate actions can return `next_page_token`. Pass that value back as `page_token` to get the next page. Do not expect the server to walk years of minute bars in one request.

Successful responses are Alpaca's JSON, unchanged. A failed Alpaca call keeps Alpaca's HTTP status and `message`, including `403` when the plan does not include the requested feed. Local validation errors are `400` `{ "error": "..." }`. A missing or wrong bearer token is `401`.

Omit `account`, or pass `100k`, to use the original paper keys. Pass `?account=1k` to use the $1k paper keys. Market data is the same product either way; the query only chooses which key pair signs the Alpaca request.

### Feeds and plan limits

Alpaca's free Basic plan (the default for paper and live trading accounts) includes:

- Stocks: real-time **IEX**. Latest SIP quotes, trades, and snapshots need Algo Trader Plus. Historical SIP is allowed when `end` is at least 15 minutes old. `delayed_sip` is SIP delayed 15 minutes.
- Options: the free **indicative** feed. OPRA needs a subscription. Historical option data starts in February 2024.
- Historical stock bars go back to 2016. Basic historical rate limit is 200 requests per minute.

These routes default stock `feed` to `iex` and option `feed` to `indicative`, which Basic can use. Pass `feed=sip` or `feed=opra` when the account has that data. If it does not, Alpaca's 403 is returned as-is.

`GET /api/robby/v1/alpaca/options` is the older reshaped chain (contracts array). Use `/options/snapshots` below when you want Alpaca's raw chain payload.

### Stock bars

`GET /api/robby/v1/alpaca/bars`

| Param | Notes |
| --- | --- |
| `symbols` | Required. One ticker or a comma-separated list, up to 100. `symbol` is accepted as an alias. |
| `timeframe` | Required. `1Min`, `5Min`, `15Min`, `1Hour`, or `1Day`. |
| `start`, `end` | Optional. `YYYY-MM-DD` or RFC-3339. |
| `limit` | Optional. Default 1000, max 10000. Counts bars across all symbols on this page. |
| `adjustment` | Optional. `raw` (default), `split`, `dividend`, `spin-off`, `all`, or a comma list such as `split,dividend`. |
| `feed` | Optional. `iex` (default), `sip`, or `delayed_sip`. |
| `page_token` | Optional. The previous response's `next_page_token`. |
| `sort` | Optional. `asc` (Alpaca default) or `desc`. |
| `asof` | Optional. `YYYY-MM-DD` symbol-mapping date. |
| `account` | Optional. `100k` or `1k`. |

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/bars?symbols=AAPL,MSFT&timeframe=1Min&start=2024-01-02&end=2024-01-03&limit=1000&feed=iex" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "bars": {
    "AAPL": [
      { "t": "2024-01-02T14:30:00Z", "o": 187.15, "h": 187.44, "l": 187.01, "c": 187.20, "v": 123456, "n": 890, "vw": 187.22 }
    ]
  },
  "next_page_token": "QUFQTHwxfE1pbnwyMDI0LTAxLTAyVDE0OjMwOjAwLjAwMDAwMDAwMFo="
}
```

When `next_page_token` is a non-empty string, call the same URL again with `page_token` set to that value. Stop when it is null.

### Latest stock quotes, trades, and snapshots

`GET /api/robby/v1/alpaca/quotes`  
`GET /api/robby/v1/alpaca/trades`  
`GET /api/robby/v1/alpaca/snapshots`

`symbols` is required (comma-separated, up to 100). `feed` defaults to `iex`. `delayed_sip` and `sip` are accepted; latest SIP needs Algo Trader Plus.

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/quotes?symbols=AAPL,SPY" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "quotes": {
    "AAPL": { "t": "2026-12-29T15:00:00.123456789Z", "ax": "V", "ap": 190.12, "as": 200, "bx": "V", "bp": 190.10, "bs": 100 }
  }
}
```

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/trades?symbols=AAPL" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "trades": {
    "AAPL": { "t": "2026-12-29T15:00:00.123456789Z", "x": "V", "p": 190.11, "s": 100, "c": ["@"], "i": 123, "z": "C" }
  }
}
```

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/snapshots?symbols=AAPL,SPY" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

A snapshot includes `latestTrade`, `latestQuote`, `minuteBar`, `dailyBar`, and `prevDailyBar` for each symbol.

### Option bars

`GET /api/robby/v1/alpaca/options/bars`

`symbols` is required: OCC contract symbols, comma-separated, up to 100. `timeframe` is required (`1Min`, `5Min`, `15Min`, `1Hour`, `1Day`). Optional `start`, `end`, `limit` (default 1000, max 10000), `page_token`, and `sort`. Alpaca's option bars endpoint does not take a `feed` parameter. History starts in February 2024.

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/options/bars?symbols=AAPL270116C00200000&timeframe=1Day&start=2024-02-01&limit=1000" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "bars": {
    "AAPL270116C00200000": [
      { "t": "2024-02-01T05:00:00Z", "o": 12.4, "h": 12.8, "l": 12.1, "c": 12.6, "v": 40, "n": 18, "vw": 12.5 }
    ]
  },
  "next_page_token": null
}
```

### Option chain snapshots

`GET /api/robby/v1/alpaca/options/snapshots`

`symbol` is the underlying ticker. Optional filters: `feed` (`indicative` default, or `opra`), `type` (`call` or `put`), `expiration_date`, `expiration_date_gte`, `expiration_date_lte`, `strike_price_gte`, `strike_price_lte`, `limit` (default 100, max 1000), `page_token`. Each contract snapshot includes the latest quote, latest trade, implied volatility, and greeks when Alpaca sends them.

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/options/snapshots?symbol=AAPL&feed=indicative&type=call&expiration_date_gte=2027-01-01&expiration_date_lte=2027-03-31&strike_price_gte=180&strike_price_lte=220&limit=100" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "snapshots": {
    "AAPL270116C00200000": {
      "latestQuote": { "bp": 12.4, "ap": 12.6 },
      "latestTrade": { "p": 12.5 },
      "impliedVolatility": 0.24,
      "greeks": { "delta": 0.55, "gamma": 0.02, "theta": -0.04, "vega": 0.18, "rho": 0.09 }
    }
  },
  "next_page_token": null
}
```

### Latest option quotes

`GET /api/robby/v1/alpaca/options/quotes`

`symbols` is required (OCC contracts, up to 100). `feed` defaults to `indicative`. Pass `feed=opra` only if the account has OPRA.

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/options/quotes?symbols=AAPL270116C00200000&feed=indicative" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "quotes": {
    "AAPL270116C00200000": { "t": "2026-12-29T15:00:00.123456789Z", "bp": 12.4, "ap": 12.6, "bs": 10, "as": 12 }
  }
}
```

### Corporate actions

`GET /api/robby/v1/alpaca/corporate-actions`

Optional `symbols`, `types` (comma-separated, for example `forward_split,cash_dividend`), `start`, `end` (`YYYY-MM-DD`), `limit` (default 100, max 1000), `page_token`, `sort`, and `data_quality` (`complete` or `all`).

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/corporate-actions?symbols=AAPL&types=forward_split,cash_dividend&start=2020-01-01&end=2026-12-31" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

The body is Alpaca's `{ "corporate_actions": { ... }, "next_page_token": ... }`.

### Trading calendar

`GET /api/robby/v1/alpaca/calendar`

Optional `start` and `end` (`YYYY-MM-DD`). This calls Alpaca's trading calendar, not the market-data host. The body is an array of session objects with `date`, `open`, and `close`.

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alpaca/calendar?start=2026-12-01&end=2026-12-31" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
[
  { "date": "2026-12-01", "open": "09:30", "close": "16:00" }
]
```

## Alpha Vantage market data

These routes are read-only. They do not place, cancel, or stage an order. They are neutral market data: the same numbers for a lead on the Alpaca tab or the Robinhood tab. Account-specific books stay on their own tabs.

The key is `ALPHA_VANTAGE_API_KEY`, server-only. Never prefix it with `NEXT_PUBLIC_` and never send it to the browser. A missing key returns:

```json
{ "error": "alpha_vantage_not_configured" }
```

HTTP 503. The trading panel then says Alpha Vantage is not configured.

The key is the free tier: 25 requests per UTC day, and at most one request per second. Responses are cached in Supabase (`alpha_vantage_cache`). A fresh row is served without calling Alpha Vantage. Quotes stay fresh for 15 minutes, top gainers and losers for 30 minutes, news sentiment for 60 minutes, daily bars for 4 hours, and overview, earnings, and the earnings calendar for 24 hours.

Alpha Vantage sometimes answers with a top-level `Note` or `Information` string about call frequency instead of data. That body is not stored as a successful payload. If a previous row exists, the route returns it with `"stale": true` and `stale_reason` `rate_limited`. If nothing is cached, the route returns 429 `{ "error": "alpha_vantage_rate_limited" }`. The same stale path is used when the local daily counter is already at 25 (`stale_reason` `daily_limit`, or 429 `alpha_vantage_daily_limit` when there is nothing to serve). A failed call backs off for about a minute so a refresh loop cannot spend the rest of the day.

Numbered keys such as `"05. price"` are returned as camelCase (`price`, `changePercent`). Every payload includes `source` `alpha_vantage`, `fetched_at`, `cached`, and `stale`.

Apply `supabase/migrations/20261216060000_alpha_vantage_cache.sql` before using these routes. Then apply `supabase/migrations/20261224183000_alpha_vantage_research_fns.sql` before the extra research lookups. Deploy does not apply either file. Until the cache table exists, Supabase mode returns 503 `{ "error": "alpha_vantage_cache_unavailable" }`.

`GET /api/robby/v1/alphavantage/quote?symbol=IBM`

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alphavantage/quote?symbol=IBM" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "source": "alpha_vantage",
  "fetched_at": "2026-12-16T15:00:00.000Z",
  "cached": true,
  "stale": false,
  "symbol": "IBM",
  "quote": { "symbol": "IBM", "price": 182.79, "change": -0.3, "changePercent": -0.1639 }
}
```

`GET /api/robby/v1/alphavantage/overview?symbol=IBM` is company fundamentals (name, sector, market cap, PE, EPS, and the rest of OVERVIEW, with PascalCase keys turned into camelCase).

`GET /api/robby/v1/alphavantage/earnings?symbol=IBM` returns `annualEarnings` and `quarterlyEarnings`.

`GET /api/robby/v1/alphavantage/earnings-calendar` takes an optional `symbol` and `horizon` (`3month`, `6month`, or `12month`, default `3month`). The upstream file is CSV. The route returns JSON. Without a symbol, the soonest 100 reports are returned and `truncated` is true when there are more.

`GET /api/robby/v1/alphavantage/news` calls NEWS_SENTIMENT. Optional `tickers` (comma-separated, up to 8) and `topics` (up to 3, for example `technology` or `financial_markets`). `limit` defaults to 15 and maxes at 50. Items are trimmed to `title`, `url`, `source`, `timePublished`, `overallSentimentScore`, `overallSentimentLabel`, and `tickerSentiment`. `timePublished` keeps the clock time Alpha Vantage sent (`2026-12-16T15:00:00`) and does not invent a timezone.

```bash
curl -sS "https://dallin-dashboard.vercel.app/api/robby/v1/alphavantage/news?tickers=AAPL,MSFT&topics=technology&limit=10" \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

`GET /api/robby/v1/alphavantage/movers` is TOP_GAINERS_LOSERS: `topGainers`, `topLosers`, and `mostActivelyTraded`, each with `ticker`, `price`, `changeAmount`, `changePercent`, and `volume`.

`GET /api/robby/v1/alphavantage/daily?symbol=IBM` is TIME_SERIES_DAILY compact (the last 100 sessions, oldest first). `outputsize=full` is not accepted.

`GET /api/robby/v1/alphavantage/usage` does not call Alpha Vantage. It reports how many of the 25 requests were used today and how the cache looks.

```bash
curl -sS https://dallin-dashboard.vercel.app/api/robby/v1/alphavantage/usage \
  -H "Authorization: Bearer YOUR_ROBBY_API_TOKEN"
```

```json
{
  "source": "alpha_vantage",
  "configured": true,
  "day": "2026-12-16",
  "limit": 25,
  "used": 3,
  "remaining": 22,
  "requests_per_second": 1,
  "cooldown_until": null,
  "cache": { "entries": 6, "fresh": 4, "stale": 2 },
  "ttls_seconds": { "quote": 900, "movers": 1800, "news": 3600, "daily": 14400, "overview": 86400, "earnings": 86400, "earnings_calendar": 86400 }
}
```

The trading page reads the same cache through the owner's session, not this bearer token: `GET /api/trading/alphavantage/movers`, `/news`, `/quote`, `/overview`, and `/usage`.

## What the dashboard does

These routes use Dallin's signed-in session, not the bearer token. A signed-out caller gets 401. Demo mode has no session and cannot place an order, including a production process started with `ALLOW_DEMO_BUILD`.

- `GET /api/robby/state` — ideas, the latest snapshot, and whether Alpaca is paper or live
- `GET /api/robby/chat` and `POST /api/robby/chat` — the owner's chat. The model can save a pending idea. It can also call read-only market tools on both the Robinhood and Alpaca tabs: Alpha Vantage (`lookupTicker`, `getMarketMovers`, `getNewsSentiment`, `getTechnicalIndicator`, `getInsiderActivity`, `getEarningsIntel`, `getMacroIndicator`, `getOptionsSentiment`) and Alpaca (`getAlpacaBars`, `getAlpacaMarketNews`). It can search the live web with `webSearch`, which is AI Gateway Perplexity search (`gateway.tools.perplexitySearch`). That search uses the existing AI Gateway key or Vercel OIDC and needs no extra env var. Alpha Vantage tools reuse the same cache and 25/day guard as `/api/trading/alphavantage/*`. Extra research lookups stay on demand. Alpaca tools reuse `getBars`, `latestPrice`, and `getNews`. These feeds are leads to cross-check, not a single source of truth. A price check uses `lookupTicker` without fundamentals. Chat still cannot place an order.
- `POST /api/robby/ideas/{id}/approve` — body is the exact order on the confirm dialog. A mismatch returns 409. For an `alpaca_paper` equity, option, or crypto idea, a matching confirm places the Alpaca order and stores `alpaca_order_id` and `alpaca_status`. A fill or a failure shows on the idea. `mcp` and `individual` ideas are refused.
- `POST /api/robby/ideas/{id}/reject` — body `{}`

Approve is refused for individual, option, and crypto ideas. The button is not shown for them either.

`POST /api/robby/v1/approvals/{id}` records a result Robby reports. It does not call Alpaca.

## Setup

1. Apply `supabase/migrations/20261213060000_robby.sql`.
2. In Vercel, set `ROBBY_API_TOKEN` and, for local chat, `AI_GATEWAY_API_KEY`. On Vercel, AI Gateway can use OIDC instead of that key.
3. Alpaca uses the keys already documented in `.env.example`: `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET_KEY`, and `ALPACA_ENV` (`paper` unless set to exactly `live`). `ALPACA_MAX_ORDER_USD` caps each live order (default 1000). `ALPACA_PAPER_MAX_ORDER_USD` caps each $100k paper order (default 5000). The $1k book uses `ALPACA_PAPER_1K_API_KEY_ID`, `ALPACA_PAPER_1K_API_SECRET_KEY`, and `ALPACA_PAPER_1K_MAX_ORDER_USD` (default 250), and it always calls the paper API.
4. Apply `supabase/migrations/20261213120000_alpaca_paper.sql` after the Robby migration. Deploy does not apply it. Pending `mcp` ideas stay advice. Repost them as `alpaca_paper` to trade them.
5. Optional: `ROBBY_MODEL`, a `provider/model` id from `https://ai-gateway.vercel.sh/v1/models`. The default is `anthropic/claude-sonnet-5.5`.
6. Apply `supabase/migrations/20261213143000_robby_auto_source.sql` after the Alpaca paper migration. Deploy does not apply it. Until it is applied, autonomous orders cannot be saved (`source` `auto`). `ROBBY_AUTONOMOUS_PAPER=off` disables those routes. Leave it unset or `on` to allow paper only.
7. Apply `supabase/migrations/20261216060000_alpha_vantage_cache.sql`. Deploy does not apply it. In Vercel, set `ALPHA_VANTAGE_API_KEY` (server-only, never `NEXT_PUBLIC_`) and redeploy. The free tier allows 25 requests per day. The trading panel and `/api/robby/v1/alphavantage/*` stay dark until both the migration and the key are in place.
8. Apply `supabase/migrations/20261228220000_robby_message_account.sql` before Robby posts a chat line with `account`. Deploy does not apply it.
