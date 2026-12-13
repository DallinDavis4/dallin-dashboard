import assert from "node:assert/strict";
import test from "node:test";
import { cryptoTicket } from "./crypto-order";
import { equityTicket } from "./equity-order";
import { occMatches, parseOcc } from "./occ";
import { optionTicket } from "./option-order";
import { orderCapUsd } from "../order-cap";
import { sellBlockReason } from "./sell-guard";
import { tradeTicket } from "./trade-ticket";
import type { OptionsStructure, RobbyIdea } from "./types";

const NOW = "2026-12-11T20:00:00.000Z";

function base(overrides: Partial<RobbyIdea> = {}): RobbyIdea {
  return {
    id: "00000000-0000-4000-8000-000000000010",
    client_key: null,
    source: "robby",
    ticker: "VTI",
    account: "alpaca_paper",
    call: "buy",
    side: "buy",
    amount_usd: 500,
    order_type: "market",
    limit_price: null,
    thesis: "Paper test.",
    risks: "Paper only.",
    options: null,
    reference_price: null,
    expires_at: NOW,
    instrument: "equity",
    occ_symbol: null,
    contracts: null,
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

const call: OptionsStructure = {
  structure: "long_call",
  expiration: "2027-04-16",
  strike: 110,
  contracts: 1,
  premium_usd: 1675,
  max_loss_usd: 1675,
  breakeven: 126.75,
};

test("OCC symbol CSCO270416C00110000 matches the contract terms", () => {
  const parsed = parseOcc("CSCO270416C00110000");
  assert.equal(parsed?.underlying, "CSCO");
  assert.equal(parsed?.expiration, "2027-04-16");
  assert.equal(parsed?.kind, "C");
  assert.equal(parsed?.strike, 110);
  assert.equal(occMatches({ symbol: "CSCO270416C00110000", underlying: "CSCO", expiration: "2027-04-16", strike: 110, structure: "long_call" }), true);
  assert.equal(occMatches({ symbol: "CSCO270416C00110000", underlying: "CSCO", expiration: "2027-04-16", strike: 100, structure: "long_call" }), false);
  assert.equal(parseOcc("NOPE"), null);
});

test("option and crypto tickets are paper-only and carry the exact order", () => {
  const option = optionTicket(base({
    ticker: "CSCO",
    instrument: "option",
    order_type: "limit",
    limit_price: 16.75,
    amount_usd: 1675,
    contracts: 1,
    occ_symbol: "CSCO270416C00110000",
    options: call,
  }));
  assert.equal(option?.symbol, "CSCO270416C00110000");
  assert.equal(option?.qty, 1);
  assert.equal(option?.limit_price, 16.75);
  assert.equal(option?.premium_usd, 1675);
  assert.equal(option?.side, "buy");
  assert.equal(optionTicket(base({ ticker: "CSCO", instrument: "option", account: "mcp", options: call, occ_symbol: "CSCO270416C00110000", contracts: 1, limit_price: 16.75, order_type: "limit" })), null);

  const crypto = cryptoTicket(base({ ticker: "BTC/USD", instrument: "crypto", amount_usd: 250 }));
  assert.deepEqual(crypto && { symbol: crypto.symbol, notional: crypto.notional, type: crypto.type }, { symbol: "BTC/USD", notional: 250, type: "market" });
  assert.equal(cryptoTicket(base({ ticker: "BTC", instrument: "crypto", amount_usd: 250 })), null);

  const wrapped = tradeTicket(base({ ticker: "ETH/USD", instrument: "crypto", order_type: "limit", limit_price: 3000, order_qty: 0.1, amount_usd: 300 }));
  assert.equal(wrapped?.time_in_force, "gtc");
  assert.equal(wrapped?.qty, 0.1);
  assert.equal(wrapped?.estimated_usd, 300);
  assert.equal(tradeTicket(base({ account: "mcp" })), null);
  assert.equal(equityTicket(base({ account: "mcp" })), null);
});

test("paper cap defaults to 5000 and live keeps the 1000 cap", () => {
  assert.equal(orderCapUsd("paper", {}), 5000);
  assert.equal(orderCapUsd("paper", { paper: "2500" }), 2500);
  assert.equal(orderCapUsd("live", {}), 1000);
  assert.equal(orderCapUsd("live", { live: "1000", paper: "9000" }), 1000);
  assert.equal(orderCapUsd("live", { live: "1500" }), 1500);
});

test("a sell cannot exceed the open long", () => {
  const position = { qty: 2, market_value: 640 };
  assert.equal(sellBlockReason({ side: "buy", qty: 10, notional: null }, null), null);
  assert.equal(sellBlockReason({ side: "sell", qty: 1, notional: null }, null), "No open long position. This sell would open a short.");
  assert.match(sellBlockReason({ side: "sell", qty: 3, notional: null }, position) ?? "", /larger than the long/);
  assert.equal(sellBlockReason({ side: "sell", qty: 2, notional: null }, position), null);
  assert.match(sellBlockReason({ side: "sell", qty: null, notional: 700 }, position) ?? "", /position value/);
  assert.equal(sellBlockReason({ side: "sell", qty: null, notional: 640 }, position), null);
});
