import assert from "node:assert/strict";
import test from "node:test";
import { parseCloseBody, parseOrderBody } from "./autonomous";
import { emptyBook, evaluateSpread, groupStrategies, type SpreadLegInput } from "./defined-risk";

const book = emptyBook();
const cap = 5000;

function leg(symbol: string, side: "buy" | "sell", intent: SpreadLegInput["position_intent"], ratio = 1): SpreadLegInput {
  return { symbol, ratio_qty: ratio, side, position_intent: intent };
}

test("bull call, iron condor, butterfly, and straddle math", () => {
  const bull = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 2,
      legs: [leg("AAPL270116C00100000", "buy", "buy_to_open"), leg("AAPL270116C00110000", "sell", "sell_to_open")],
    },
    book,
    cap,
  );
  assert.equal(bull.ok, true);
  if (bull.ok) {
    assert.equal(bull.risk.strategy, "bull_call_spread");
    assert.equal(bull.risk.max_loss_usd, 200);
    assert.equal(bull.risk.max_profit_usd, 800);
    assert.deepEqual(bull.risk.breakevens, [102]);
  }

  const condor = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: -1.5,
      legs: [
        leg("AAPL270116P00190000", "buy", "buy_to_open"),
        leg("AAPL270116P00195000", "sell", "sell_to_open"),
        leg("AAPL270116C00205000", "sell", "sell_to_open"),
        leg("AAPL270116C00210000", "buy", "buy_to_open"),
      ],
    },
    book,
    cap,
  );
  assert.equal(condor.ok, true);
  if (condor.ok) {
    assert.equal(condor.risk.strategy, "iron_condor");
    assert.equal(condor.risk.max_loss_usd, 350);
    assert.equal(condor.risk.max_profit_usd, 150);
    assert.deepEqual(condor.risk.breakevens, [193.5, 206.5]);
  }

  const fly = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 1.5,
      legs: [
        leg("AAPL270116C00090000", "buy", "buy_to_open"),
        leg("AAPL270116C00100000", "sell", "sell_to_open", 2),
        leg("AAPL270116C00110000", "buy", "buy_to_open"),
      ],
    },
    book,
    cap,
  );
  assert.equal(fly.ok, true);
  if (fly.ok) {
    assert.equal(fly.risk.strategy, "call_butterfly");
    assert.equal(fly.risk.max_loss_usd, 150);
    assert.equal(fly.risk.max_profit_usd, 850);
  }

  const straddle = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 5,
      legs: [leg("AAPL270116C00100000", "buy", "buy_to_open"), leg("AAPL270116P00100000", "buy", "buy_to_open")],
    },
    book,
    cap,
  );
  assert.equal(straddle.ok, true);
  if (straddle.ok) {
    assert.equal(straddle.risk.strategy, "long_straddle");
    assert.equal(straddle.risk.max_loss_usd, 500);
    assert.equal(straddle.risk.max_profit_usd, null);
    assert.deepEqual(straddle.risk.breakevens, [95, 105]);
  }
});

test("naked shorts, mismatched ratios, and an early long are rejected", () => {
  const naked = evaluateSpread(
    { order_class: "simple", qty: 1, limit_price: 1.5, legs: [leg("AAPL270116P00100000", "sell", "sell_to_open")] },
    book,
    cap,
  );
  assert.equal(naked.ok, false);
  if (!naked.ok) assert.match(naked.error, /Naked short put/);

  const ratio = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 1,
      legs: [leg("AAPL270116C00100000", "buy", "buy_to_open"), leg("AAPL270116C00110000", "sell", "sell_to_open", 2)],
    },
    book,
    cap,
  );
  assert.equal(ratio.ok, false);
  if (!ratio.ok) assert.match(ratio.error, /2-short\/1-long|Naked short call/);

  const gcd = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 1,
      legs: [leg("AAPL270116C00100000", "buy", "buy_to_open", 2), leg("AAPL270116C00110000", "sell", "sell_to_open", 4)],
    },
    book,
    cap,
  );
  assert.equal(gcd.ok, false);
  if (!gcd.ok) assert.match(gcd.error, /simplest form/);

  const calendar = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 1,
      legs: [leg("AAPL270116C00100000", "buy", "buy_to_open"), leg("AAPL270320C00100000", "sell", "sell_to_open")],
    },
    book,
    cap,
  );
  assert.equal(calendar.ok, false);
  if (!calendar.ok) assert.match(calendar.error, /Naked short call/);

  const wide = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: -1,
      legs: [leg("AAPL270116C00100000", "sell", "sell_to_open"), leg("AAPL270116C00180000", "buy", "buy_to_open")],
    },
    book,
    cap,
  );
  assert.equal(wide.ok, false);
  if (!wide.ok) assert.match(wide.error, /5000/);
});

test("a covered call is defined risk against shares, and closing a spread is one order", () => {
  const covered = evaluateSpread(
    { order_class: "simple", qty: 1, limit_price: 1.5, legs: [leg("AAPL270116C00045000", "sell", "sell_to_open")] },
    { positions: [], shares: 100, share_price: 40 },
    cap,
  );
  assert.equal(covered.ok, true);
  if (covered.ok) {
    assert.equal(covered.risk.strategy, "covered_call");
    assert.equal(covered.risk.max_loss_usd, 3850);
    assert.equal(covered.risk.max_profit_usd, 650);
    assert.deepEqual(covered.risk.breakevens, [38.5]);
  }

  const shy = evaluateSpread(
    { order_class: "simple", qty: 1, limit_price: 1.5, legs: [leg("AAPL270116C00045000", "sell", "sell_to_open")] },
    { positions: [], shares: 50, share_price: 40 },
    cap,
  );
  assert.equal(shy.ok, false);

  const open = { positions: [{ symbol: "AAPL270116C00100000", qty: 1 }, { symbol: "AAPL270116C00110000", qty: -1 }], shares: 0, share_price: null };
  const closing = evaluateSpread(
    {
      order_class: "mleg",
      qty: 1,
      limit_price: 1,
      legs: [leg("AAPL270116C00100000", "sell", "sell_to_close"), leg("AAPL270116C00110000", "buy", "buy_to_close")],
    },
    open,
    cap,
  );
  assert.equal(closing.ok, true);
  if (closing.ok) assert.equal(closing.risk.max_loss_usd, 100);

  const nakedClose = evaluateSpread(
    { order_class: "simple", qty: 1, limit_price: 2, legs: [leg("AAPL270116C00100000", "sell", "sell_to_close")] },
    open,
    cap,
  );
  assert.equal(nakedClose.ok, false);
  if (!nakedClose.ok) assert.match(nakedClose.error, /Naked short call/);
});

test("the request parser and the strategy group", () => {
  const parsed = parseOrderBody({
    idempotency_key: "aapl-bull-call-2026-12-15",
    order_class: "mleg",
    qty: 1,
    limit_price: 2.15,
    thesis: "Bull call spread.",
    legs: [
      { symbol: "AAPL270116C00190000", ratio_qty: 1, side: "buy", position_intent: "buy_to_open" },
      { symbol: "AAPL270116C00210000", ratio_qty: 1, side: "sell", position_intent: "sell_to_open" },
    ],
  });
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.value.legs?.length, 2);

  const close = parseCloseBody({
    idempotency_key: "close-aapl-bull-call",
    qty: 1,
    limit_price: 3.4,
    legs: [
      { symbol: "AAPL270116C00190000", ratio_qty: 1, side: "sell" },
      { symbol: "AAPL270116C00210000", ratio_qty: 1, side: "buy" },
    ],
  });
  assert.equal(close.ok, true);
  if (close.ok) assert.equal(close.value.legs?.[1]?.position_intent, "buy_to_close");

  const groups = groupStrategies([
    { symbol: "AAPL270116C00100000", qty: 1, side: "long", avg_entry_price: 3, current_price: 4, market_value: 400, unrealized_pl: 100 },
    { symbol: "AAPL270116C00110000", qty: 1, side: "short", avg_entry_price: 1, current_price: 0.5, market_value: -50, unrealized_pl: 50 },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.strategy, "bull_call_spread");
  assert.equal(groups[0]?.max_loss_usd, 200);
  assert.equal(groups[0]?.legs.length, 2);
});
