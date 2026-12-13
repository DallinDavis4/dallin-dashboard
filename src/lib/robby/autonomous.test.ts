import assert from "node:assert/strict";
import test from "node:test";
import { autonomousPaperBlock, capBlock, PAPER_TRADING_URL, pennyBlock, planClose, planDirectOrder } from "./autonomous";

const paper = { alpacaEnv: "paper", tradingBaseUrl: PAPER_TRADING_URL, killSwitch: "on", demoMode: false };

test("autonomous orders refuse live, a non-paper host, demo mode, and the kill switch", () => {
  assert.equal(autonomousPaperBlock(paper), null);
  assert.equal(autonomousPaperBlock({ ...paper, killSwitch: undefined }), null);
  assert.equal(autonomousPaperBlock({ ...paper, alpacaEnv: undefined }), null);
  assert.match(autonomousPaperBlock({ ...paper, alpacaEnv: "live" }) ?? "", /live/);
  assert.match(autonomousPaperBlock({ ...paper, alpacaEnv: " LIVE " }) ?? "", /live/);
  assert.match(autonomousPaperBlock({ ...paper, tradingBaseUrl: "https://api.alpaca.markets" }) ?? "", /paper-api\.alpaca\.markets/);
  assert.match(autonomousPaperBlock({ ...paper, tradingBaseUrl: "https://paper-api.alpaca.markets.evil.example" }) ?? "", /paper-api/);
  assert.equal(autonomousPaperBlock({ ...paper, tradingBaseUrl: `${PAPER_TRADING_URL}/` }), null);
  assert.match(autonomousPaperBlock({ ...paper, demoMode: true }) ?? "", /Demo mode/);
  assert.match(autonomousPaperBlock({ ...paper, killSwitch: "off" }) ?? "", /ROBBY_AUTONOMOUS_PAPER=off/);
  assert.match(autonomousPaperBlock({ ...paper, alpacaEnv: "live", killSwitch: "off", tradingBaseUrl: PAPER_TRADING_URL }) ?? "", /live/);
});

test("the paper cap and the five dollar equity rule", () => {
  assert.equal(capBlock(5000, 5000), null);
  assert.match(capBlock(5000.02, 5000) ?? "", /5000/);
  assert.equal(pennyBlock("buy", 5), null);
  assert.match(pennyBlock("buy", 4.99) ?? "", /under \$5/);
  assert.equal(pennyBlock("sell", 1.5), null);
  assert.match(pennyBlock("buy", null) ?? "", /missing price/);
});

test("equity, crypto, and the CSCO call plan inside the paper rules", () => {
  const vti = planDirectOrder(
    { instrument: "equity", symbol: "vti", side: "buy", type: "market", notional: 500 },
    { price: 320, cap: 5000, held: null },
  );
  assert.equal(vti.ok, true);
  if (vti.ok) {
    assert.equal(vti.plan.time_in_force, "day");
    assert.equal(vti.plan.notional, 500);
  }

  const cheap = planDirectOrder(
    { instrument: "equity", symbol: "PENY", side: "buy", type: "limit", qty: 10, limit_price: 3 },
    { price: 3, cap: 5000, held: null },
  );
  assert.equal(cheap.ok, false);

  const fractional = planDirectOrder(
    { instrument: "equity", symbol: "VTI", side: "buy", type: "limit", qty: 0.5, limit_price: 320 },
    { price: 320, cap: 5000, held: null },
  );
  assert.equal(fractional.ok, true);
  if (fractional.ok) assert.equal(fractional.plan.estimated_usd, 160);

  const crypto = planDirectOrder(
    { instrument: "crypto", symbol: "btc/usd", side: "buy", type: "market", notional: 250 },
    { price: null, cap: 5000, held: null },
  );
  assert.equal(crypto.ok, true);
  if (crypto.ok) {
    assert.equal(crypto.plan.symbol, "BTC/USD");
    assert.equal(crypto.plan.time_in_force, "gtc");
  }

  const call = planDirectOrder(
    { instrument: "option", symbol: "CSCO270416C00110000", side: "buy", limit_price: 16.75, contracts: 1 },
    { price: null, cap: 5000, held: null },
  );
  assert.equal(call.ok, true);
  if (call.ok) {
    assert.equal(call.plan.estimated_usd, 1675);
    assert.equal(call.plan.underlying, "CSCO");
    assert.equal(call.plan.options?.structure, "long_call");
    assert.equal(call.plan.time_in_force, "day");
  }

  const tooBig = planDirectOrder(
    { instrument: "option", symbol: "CSCO270416C00110000", side: "buy", limit_price: 60, contracts: 1 },
    { price: null, cap: 5000, held: null },
  );
  assert.equal(tooBig.ok, false);

  const naked = planDirectOrder(
    { instrument: "option", symbol: "CSCO270416C00110000", side: "sell", limit_price: 16.75, contracts: 1 },
    { price: null, cap: 5000, held: null },
  );
  assert.equal(naked.ok, false);
  if (!naked.ok) assert.match(naked.error, /short/);

  const closing = planDirectOrder(
    { instrument: "option", symbol: "CSCO270416C00110000", side: "sell", limit_price: 16.75, contracts: 1 },
    { price: null, cap: 5000, held: { qty: 1, market_value: 1600 } },
  );
  assert.equal(closing.ok, true);
});

test("a close sells only the open long and stays inside the cap", () => {
  const closed = planClose("VTI", { cap: 5000, held: { qty: 2, market_value: 640 }, price: 320 });
  assert.equal(closed.ok, true);
  if (closed.ok) {
    assert.equal(closed.plan.side, "sell");
    assert.equal(closed.plan.qty, 2);
  }
  const over = planClose("VTI", { cap: 5000, held: { qty: 40, market_value: 12800 }, price: 320 });
  assert.equal(over.ok, false);
  const none = planClose("VTI", { cap: 5000, held: null, price: 320 });
  assert.equal(none.ok, false);
  const option = planClose("CSCO270416C00110000", { cap: 5000, held: { qty: 1, market_value: 1675 }, limit_price: 16.75, price: null });
  assert.equal(option.ok, true);
  if (option.ok) assert.equal(option.plan.side, "sell");
});
