import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { allowedIdeaAccounts, alpacaBookContext, fullExpiration, parseChatDesk } from "./chat-context";
import { robbyInstructions } from "./prompt";
import type { RobbyIdea } from "./types";

const NOW = "2026-12-11T20:00:00.000Z";

function idea(overrides: Partial<RobbyIdea> = {}): RobbyIdea {
  return {
    id: "00000000-0000-4000-8000-000000000021",
    client_key: null,
    source: "chat",
    ticker: "CSCO",
    account: "alpaca_paper",
    call: "buy",
    side: "buy",
    amount_usd: 180,
    order_type: "limit",
    limit_price: 1.8,
    thesis: "Defined-risk call on the paper book.",
    risks: "The option can expire worthless.",
    options: {
      structure: "long_call",
      expiration: "2027-02-19",
      strike: 110,
      contracts: 1,
      premium_usd: 180,
      max_loss_usd: 180,
      breakeven: 111.8,
    },
    reference_price: 108,
    expires_at: NOW,
    instrument: "option",
    occ_symbol: "CSCO270219C00110000",
    contracts: 1,
    order_qty: null,
    status: "pending",
    approval: null,
    approved_by: null,
    approved_at: null,
    rejected_by: null,
    rejected_at: null,
    executed_at: null,
    fill_price: null,
    failure_reason: null,
    reported_at: null,
    alpaca_order_id: null,
    alpaca_status: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

test("option expirations are named with the full date", () => {
  assert.equal(fullExpiration("2027-02-19"), "Feb 19, 2027");
  assert.equal(fullExpiration("2026-12-18"), "Dec 18, 2026");
  assert.equal(fullExpiration("not-a-date"), "not-a-date");
});

test("chat desk parsing keeps advice as the default and locks Alpaca to one book", () => {
  assert.deepEqual(parseChatDesk({}), { ok: true, value: { desk: "advice" } });
  assert.deepEqual(parseChatDesk({ desk: "advice", account: "1k" }), { ok: true, value: { desk: "advice" } });
  assert.deepEqual(parseChatDesk({ desk: "alpaca" }), { ok: true, value: { desk: "alpaca", slot: "100k", account: "alpaca_paper" } });
  assert.deepEqual(parseChatDesk({ desk: "alpaca", account: "1k" }), {
    ok: true,
    value: { desk: "alpaca", slot: "1k", account: "alpaca_paper_1k" },
  });
  assert.equal(parseChatDesk({ desk: "alpaca", account: "2k" }).ok, false);
  assert.equal(parseChatDesk({ desk: "live" }).ok, false);
  assert.deepEqual(allowedIdeaAccounts({ desk: "alpaca", slot: "1k", account: "alpaca_paper_1k" }), ["alpaca_paper_1k"]);
  assert.deepEqual(allowedIdeaAccounts({ desk: "alpaca", slot: "100k", account: "alpaca_paper" }), ["alpaca_paper"]);
});

test("Alpaca chat context includes the live book, grouped spreads, and paper ideas", () => {
  const text = alpacaBookContext(
    { desk: "alpaca", slot: "100k", account: "alpaca_paper" },
    {
      connected: true,
      mode: "paper",
      equity: 100_250.5,
      cash: 40_000,
      buying_power: 80_000,
      trading_blocked: false,
      positions: [
        {
          symbol: "AAPL",
          qty: 10,
          side: "long",
          avg_entry_price: 180,
          current_price: 190,
          market_value: 1900,
          unrealized_pl: 100,
        },
        {
          symbol: "CSCO270219C00110000",
          qty: 1,
          side: "long",
          avg_entry_price: 1.8,
          current_price: 2.1,
          market_value: 210,
          unrealized_pl: 30,
        },
        {
          symbol: "CSCO270219C00120000",
          qty: 1,
          side: "short",
          avg_entry_price: 0.9,
          current_price: 1.0,
          market_value: -100,
          unrealized_pl: -10,
        },
      ],
      orders: [
        {
          id: "order-1",
          symbol: "AAPL",
          side: "buy",
          type: "limit",
          qty: 2,
          notional: null,
          limit_price: 185,
          stop_price: null,
          status: "new",
        },
        {
          id: "order-2",
          symbol: "MSFT",
          side: "buy",
          type: "market",
          qty: 1,
          notional: null,
          limit_price: null,
          stop_price: null,
          status: "filled",
        },
      ],
      strategies: [
        {
          id: "csco-spread",
          strategy: "bull_call_spread",
          label: "Bull call spread",
          underlying: "CSCO",
          legs: [
            { symbol: "CSCO270219C00110000", side: "long", qty: 1, strike: 110, expiration: "2027-02-19", right: "call" },
            { symbol: "CSCO270219C00120000", side: "short", qty: 1, strike: 120, expiration: "2027-02-19", right: "call" },
          ],
          net_cost_usd: 90,
          market_value_usd: 110,
          unrealized_pl_usd: 20,
          max_loss_usd: 90,
          max_profit_usd: 910,
          breakevens: [110.9],
        },
      ],
    },
    [idea(), idea({ id: "00000000-0000-4000-8000-000000000022", account: "mcp", ticker: "VTI", options: null, occ_symbol: null, instrument: "equity" })],
  );

  assert.match(text, /alpaca_paper/);
  assert.match(text, /equity \$100250\.50/);
  assert.match(text, /cash \$40000\.00/);
  assert.match(text, /buying power \$80000\.00/);
  assert.match(text, /AAPL long qty 10/);
  assert.match(text, /CSCO270219C00110000/);
  assert.match(text, /exp Feb 19, 2027/);
  assert.match(text, /Bull call spread CSCO/);
  assert.match(text, /buy 2 AAPL limit/);
  assert.doesNotMatch(text, /MSFT/);
  assert.match(text, /Defined-risk call on the paper book/);
  assert.doesNotMatch(text, /VTI/);
  assert.match(text, /MCP and Individual holdings are out of scope/);
});

test("Alpaca chat instructions stay on the selected paper book and name full expirations", () => {
  const text = robbyInstructions("Live book.", { desk: "alpaca", slot: "1k", account: "alpaca_paper_1k" });
  assert.match(text, /Feb 19, 2027/);
  assert.match(text, /alpaca_paper_1k/);
  assert.match(text, /\$1k/);
  assert.match(text, /Do not tag mcp or individual/);
  assert.match(text, /Never claim a trade was placed/);
  assert.match(text, /You do not confirm, and you do not place the order/);
});

test("Alpaca chat backend stays wired to the selected paper book", async () => {
  const root = path.resolve("src");
  const panel = await readFile(path.join(root, "components/trading/RobbyPanel.tsx"), "utf8");
  const trading = await readFile(path.join(root, "components/trading/TradingPanel.tsx"), "utf8");
  const chat = await readFile(path.join(root, "components/trading/RobbyChat.tsx"), "utf8");
  const route = await readFile(path.join(root, "app/api/robby/chat/route.ts"), "utf8");
  assert.match(panel, /lane === "paper"/);
  assert.match(panel, /notesForTab/);
  assert.match(panel, /Robby notes/);
  assert.doesNotMatch(panel, /Ask Robby/);
  assert.doesNotMatch(trading, /Ask Robby|PaperAskRobby|RobbyChat/);
  assert.match(chat, /desk === "alpaca" \? \{ account: slot \}/);
  assert.match(route, /loadAlpacaChatContext/);
  assert.match(route, /proposeIdeaToolFor/);
  assert.match(route, /marketLookupTools/);
  assert.match(route, /webSearchTool/);
  assert.doesNotMatch(route, /placeOrder|cancelOrder|approveOwned/);
});
