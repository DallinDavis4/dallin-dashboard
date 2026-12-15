import assert from "node:assert/strict";
import test from "node:test";
import { planClose, planDirectOrder, parseOrderBody } from "./autonomous";
import {
  assessEquityOrder,
  childStopIds,
  columnOrderType,
  flattenAlpacaOrders,
  paperEquityBlock,
  readEquityOrder,
  type BrokerOrderView,
} from "./equity-stop";

const held = { qty: 10, market_value: 5000 };
const ctx = { price: 500, cap: 5000, held: null as typeof held | null };

test("a buy bracket and an OTO keep the stop under the price and the target above it", () => {
  const bracket = planDirectOrder(
    {
      instrument: "equity",
      symbol: "spy",
      side: "buy",
      type: "market",
      qty: 2,
      time_in_force: "day",
      order_class: "bracket",
      take_profit: 510,
      stop_price: 490,
    },
    { ...ctx, held: null },
  );
  assert.equal(bracket.ok, true);
  if (bracket.ok) {
    assert.equal(bracket.plan.equity_order?.order_class, "bracket");
    assert.equal(bracket.plan.equity_order?.stop_price, 490);
    assert.equal(bracket.plan.equity_order?.take_profit, 510);
    assert.equal(bracket.plan.time_in_force, "day");
    assert.equal(bracket.plan.estimated_usd, 1000);
    assert.equal(columnOrderType(bracket.plan.type), "market");
  }

  const wrong = assessEquityOrder(
    {
      side: "buy",
      type: "limit",
      order_class: "bracket",
      qty: 1,
      notional: null,
      limit_price: 500,
      stop_price: 501,
      stop_limit_price: null,
      trail_price: null,
      trail_percent: null,
      take_profit: 520,
      time_in_force: "gtc",
    },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.match(wrong.error, /below/);

  const oto = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "buy", type: "limit", qty: 1, limit_price: 499, order_class: "oto", stop_price: 480, time_in_force: "gtc" },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(oto.ok, true);
  if (oto.ok) {
    assert.equal(oto.plan.equity_order?.order_class, "oto");
    assert.equal(oto.plan.equity_order?.take_profit, null);
    assert.equal(oto.plan.time_in_force, "gtc");
    assert.equal(oto.plan.limit_price, 499);
  }

  const noStop = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "buy", type: "market", qty: 1, order_class: "oto" },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(noStop.ok, false);
  if (!noStop.ok) assert.match(noStop.error, /stop_loss|stop_price|hard stop/i);
});

test("sell stops and trailing stops have to protect a long, and buy stops have to sit above the market", () => {
  const sell = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "stop", qty: 2, stop_price: 490 },
    { price: 500, cap: 5000, held },
  );
  assert.equal(sell.ok, true);
  if (sell.ok) assert.equal(sell.plan.type, "stop");

  const through = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "stop", qty: 2, stop_price: 505 },
    { price: 500, cap: 5000, held },
  );
  assert.equal(through.ok, false);
  if (!through.ok) assert.match(through.error, /below/);

  const naked = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "stop", qty: 2, stop_price: 490 },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(naked.ok, false);
  if (!naked.ok) assert.match(naked.error, /short/);

  const buyStop = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "buy", type: "stop", qty: 1, stop_price: 505 },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(buyStop.ok, true);

  const buyUnder = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "buy", type: "stop", qty: 1, stop_price: 495 },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(buyUnder.ok, false);

  const stopLimit = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "stop_limit", qty: 2, stop_price: 490, limit_price: 491 },
    { price: 500, cap: 5000, held },
  );
  assert.equal(stopLimit.ok, false);
  if (!stopLimit.ok) assert.match(stopLimit.error, /below the stop/);

  const stopLimitOk = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "stop_limit", qty: 2, stop_price: 490, limit_price: 489 },
    { price: 500, cap: 5000, held },
  );
  assert.equal(stopLimitOk.ok, true);

  const trail = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "trailing_stop", qty: 2, trail_percent: 1, time_in_force: "day" },
    { price: 500, cap: 5000, held },
  );
  assert.equal(trail.ok, true);
  if (trail.ok) assert.equal(trail.plan.equity_order?.trail_percent, 1);

  const both = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "trailing_stop", qty: 2, trail_percent: 1, trail_price: 2 },
    { price: 500, cap: 5000, held },
  );
  assert.equal(both.ok, false);
  if (!both.ok) assert.match(both.error, /not both/);

  const shortBracket = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "sell", type: "market", qty: 1, order_class: "bracket", stop_price: 510, take_profit: 490 },
    { price: 500, cap: 5000, held },
  );
  assert.equal(shortBracket.ok, false);
  if (!shortBracket.ok) assert.match(shortBracket.error, /short/);
});

test("the paper cap, a simple market gtc, and the request parser", () => {
  const huge = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "buy", type: "market", qty: 20, order_class: "bracket", stop_price: 490, take_profit: 520 },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(huge.ok, false);
  if (!huge.ok) assert.match(huge.error, /5000/);

  const gtcMarket = planDirectOrder(
    { instrument: "equity", symbol: "SPY", side: "buy", type: "market", qty: 1, time_in_force: "gtc" },
    { price: 500, cap: 5000, held: null },
  );
  assert.equal(gtcMarket.ok, false);

  const parsed = parseOrderBody({
    idempotency_key: "spy-bracket-2026-12-15",
    instrument: "equity",
    symbol: "SPY",
    side: "buy",
    type: "market",
    qty: 2,
    time_in_force: "day",
    order_class: "bracket",
    take_profit: { limit_price: 510 },
    stop_loss: { stop_price: 490, limit_price: 489 },
    thesis: "Day trade with a hard stop.",
  });
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value.stop_price, 490);
    assert.equal(parsed.value.stop_limit_price, 489);
    assert.equal(parsed.value.take_profit, 510);
    assert.equal(parsed.value.time_in_force, "day");
  }

  const spec = parsed.ok
    ? readEquityOrder({
        kind: "equity_order",
        type: "market",
        order_class: "bracket",
        time_in_force: "day",
        stop_price: parsed.value.stop_price,
        stop_limit_price: parsed.value.stop_limit_price,
        trail_price: null,
        trail_percent: null,
        take_profit: parsed.value.take_profit,
      })
    : null;
  assert.equal(spec?.stop_price, 490);
  assert.equal(paperEquityBlock("live", "https://paper-api.alpaca.markets"), paperEquityBlock("live", "https://paper-api.alpaca.markets"));
  assert.match(paperEquityBlock("live", "https://paper-api.alpaca.markets") ?? "", /paper only/);
  assert.match(paperEquityBlock("paper", "https://api.alpaca.markets") ?? "", /paper-api/);
  assert.equal(paperEquityBlock("paper", "https://paper-api.alpaca.markets"), null);
});

test("nested open orders keep child stops, and a close cancels those ids first", () => {
  const orders = flattenAlpacaOrders(
    [
      {
        id: "parent-1",
        symbol: "SPY",
        side: "sell",
        type: "limit",
        qty: "2",
        limit_price: "510",
        status: "new",
        order_class: "oco",
        submitted_at: "2026-12-15T15:00:00Z",
        legs: [
          {
            id: "stop-1",
            symbol: "SPY",
            side: "sell",
            type: "stop",
            qty: "2",
            stop_price: "490.00",
            status: "new",
            submitted_at: "2026-12-15T15:00:00Z",
          },
        ],
      },
      {
        id: "trail-1",
        symbol: "SPY",
        side: "sell",
        type: "trailing_stop",
        qty: "1",
        trail_percent: "1.5",
        status: "accepted",
        submitted_at: "2026-12-15T15:01:00Z",
      },
      {
        id: "buy-1",
        symbol: "AAPL",
        side: "buy",
        type: "limit",
        qty: "1",
        limit_price: "200",
        status: "new",
        submitted_at: "2026-12-15T15:02:00Z",
      },
    ],
    [{ id: "old-1", symbol: "SPY", side: "buy", type: "market", qty: "2", status: "filled", filled_avg_price: "500", submitted_at: "2026-12-15T14:00:00Z" }],
  );
  const stop = orders.find((order) => order.id === "stop-1");
  assert.ok(stop);
  assert.equal(stop?.stop_price, 490);
  assert.equal(stop?.parent_order_id, "parent-1");
  assert.equal(orders.find((order) => order.id === "trail-1")?.trail_percent, 1.5);
  const ids = childStopIds("spy", orders);
  assert.deepEqual(ids.sort(), ["stop-1", "trail-1"].sort());
  assert.equal(ids.includes("buy-1"), false);
  assert.equal(ids.includes("old-1"), false);

  const view = (id: string, type: string, status: string, extra: Partial<BrokerOrderView> = {}): BrokerOrderView => ({
    id,
    symbol: "SPY",
    side: "sell",
    type,
    qty: 1,
    notional: null,
    limit_price: null,
    stop_price: null,
    trail_price: null,
    trail_percent: null,
    hwm: null,
    order_class: null,
    parent_order_id: null,
    time_in_force: "day",
    filled_qty: 0,
    filled_avg_price: null,
    status,
    submitted_at: "",
    legs: [],
    ...extra,
  });
  const plain = childStopIds("SPY", [view("limit-1", "limit", "new", { side: "sell", limit_price: 510 })]);
  assert.deepEqual(plain, []);

  const close = planClose("SPY", { cap: 5000, held, price: 500, broker_symbol: "SPY" });
  assert.equal(close.ok, true);
  if (close.ok) {
    assert.equal(close.plan.cancels_stops, true);
    assert.equal(close.plan.liquidate, true);
  }
});
