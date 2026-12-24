import assert from "node:assert/strict";
import test from "node:test";
import { afterLastReset, allocationMix, changeFrom, defaultPositionTab, describeHolding, historyPoints, nextPill, positionProgress, positionTab, spreadProgress, weekChange } from "./portfolio";
import type { HeldPosition } from "./robby/defined-risk";

test("history drops empty slots and the unfunded zero start", () => {
  const pts = historyPoints({ timestamp: [1, 2, 3, 4, 5], equity: [0, null, 100, 0, 110] });
  assert.deepEqual(
    pts.map((p) => p.v),
    [100, 0, 110],
  );
  assert.equal(pts[0].t, new Date(3000).toISOString());
  assert.deepEqual(historyPoints({}), []);
  const live = historyPoints({ timestamp: [1, 2], equity: ["2000.00", "934.93"] });
  assert.equal(live[0]?.v, 2000);
  assert.equal(live[1]?.v, 934.93);
});

test("change is measured from the base", () => {
  assert.deepEqual(changeFrom(100, 110), { amount: 10, pct: 0.1 });
  assert.equal(changeFrom(0, 5), null);
  assert.equal(changeFrom(null, 5), null);
});

test("holdings read as people say them", () => {
  assert.deepEqual(describeHolding({ symbol: "AAPL", qty: 10, side: "long" }), {
    symbol: "AAPL",
    kind: "stock",
    title: "AAPL",
    subtitle: "10 shares",
    chartSymbol: "AAPL",
  });
  assert.equal(describeHolding({ symbol: "TSLA", qty: 1, side: "long" }).subtitle, "1 share");
  assert.equal(describeHolding({ symbol: "TSLA", qty: 0.25, side: "long" }).subtitle, "0.25 shares");
  const opt = describeHolding({ symbol: "CSCO270416C00110500", qty: 2, side: "long" });
  assert.equal(opt.kind, "option");
  assert.equal(opt.title, "CSCO $110.50 Call");
  assert.equal(opt.subtitle, "2 contracts · exp Apr 16, 2027");
  assert.equal(opt.chartSymbol, "CSCO");
  assert.equal(describeHolding({ symbol: "SPY270116P00500000", qty: -1, side: "short" }).subtitle, "1 contract short · exp Jan 16, 2027");
});

test("the row pill cycles through its views", () => {
  assert.equal(nextPill("price"), "today");
  assert.equal(nextPill("equity"), "price");
});

function held(partial: Partial<HeldPosition> & Pick<HeldPosition, "symbol" | "market_value">): HeldPosition {
  return {
    qty: 1,
    side: partial.market_value < 0 ? "short" : "long",
    avg_entry_price: 1,
    current_price: 1,
    unrealized_pl: 0,
    ...partial,
  };
}

test("allocation splits stocks, option value, and cash", () => {
  assert.deepEqual(
    allocationMix(
      [
        held({ symbol: "AAPL", market_value: 400, qty: 2 }),
        held({ symbol: "CSCO270416C00110500", market_value: 80, qty: 1 }),
      ],
      120,
    ),
    { stocks: 400, spreads: 80, cash: 120 },
  );
});

test("allocation uses each spread's net value, not the sum of absolute leg values", () => {
  const mix = allocationMix(
    [
      held({ symbol: "VST", market_value: 140, qty: 1 }),
      held({ symbol: "NVDA", market_value: 160, qty: 1 }),
      held({ symbol: "HNGE", market_value: 120, qty: 1 }),
      held({ symbol: "ORCL", market_value: 122.63, qty: 1 }),
      held({ symbol: "AAPL270219C00155000", market_value: 420, qty: 2, side: "long", avg_entry_price: 8, current_price: 2.1 }),
      held({ symbol: "AAPL270219C00160000", market_value: -305, qty: 2, side: "short", avg_entry_price: 6, current_price: 1.525 }),
      held({ symbol: "NVDA270219C00120000", market_value: 280, qty: 1, side: "long", avg_entry_price: 5, current_price: 2.8 }),
      held({ symbol: "NVDA270219C00130000", market_value: -165, qty: 1, side: "short", avg_entry_price: 3, current_price: 1.65 }),
    ],
    165.67,
  );
  assert.equal(mix.stocks, 542.63);
  assert.equal(mix.spreads, 230);
  assert.equal(mix.cash, 165.67);
  const total = mix.stocks + mix.spreads + mix.cash;
  assert.equal(Math.round((mix.stocks / total) * 100), 58);
  assert.equal(Math.round((mix.spreads / total) * 100), 25);
  assert.equal(Math.round((mix.cash / total) * 100), 18);
});

test("spread progress runs from max loss to max profit", () => {
  assert.equal(spreadProgress(-200, 200, 300), 0);
  assert.equal(spreadProgress(300, 200, 300), 1);
  assert.equal(spreadProgress(50, 200, 300), 0.5);
  assert.equal(positionProgress(0), 0.5);
  assert.deepEqual(weekChange([{ t: "2026-12-17T00:00:00.000Z", v: 100 }], 110), { amount: 10, pct: 0.1 });
});

test("week P/L starts after a paper-book reset instead of the old funded balance", () => {
  const points = [
    { t: "2026-12-17T00:00:00.000Z", v: 2000 },
    { t: "2026-12-18T00:00:00.000Z", v: 1988 },
    { t: "2026-12-19T00:00:00.000Z", v: 1000 },
    { t: "2026-12-23T00:00:00.000Z", v: 950 },
  ];
  assert.deepEqual(
    afterLastReset(points).map((p) => p.v),
    [1000, 950],
  );
  const week = weekChange(points, 938.3);
  assert.ok(week);
  assert.equal(Math.round(week.amount * 10) / 10, -61.7);
  assert.equal(Math.round(week.pct * 10000) / 10000, -0.0617);
});

test("live $1k history that steps down from $2000 rebases Week P/L to the current book", () => {
  const points = [
    { t: "2026-12-17T15:00:00.000Z", v: 2000 },
    { t: "2026-12-18T15:00:00.000Z", v: 1680 },
    { t: "2026-12-19T15:00:00.000Z", v: 1310 },
    { t: "2026-12-22T15:00:00.000Z", v: 1009.03 },
    { t: "2026-12-24T15:00:00.000Z", v: 934.93 },
  ];
  const week = weekChange(points, 934.93);
  assert.ok(week);
  assert.equal(Math.round(week.amount * 100) / 100, -74.1);
});

test("live short legs with negative market value net inside each spread", () => {
  const mix = allocationMix(
    [
      held({ symbol: "VST", market_value: 40, qty: 1 }),
      held({ symbol: "NVDA", market_value: 42, qty: 1 }),
      held({ symbol: "HNGE", market_value: 20, qty: 1 }),
      held({ symbol: "ORCL", market_value: 19.5, qty: 1 }),
      held({ symbol: "AAPL270219C00155000", market_value: 510, qty: 2, side: "long" }),
      held({ symbol: "AAPL270219C00160000", market_value: -390, qty: -2, side: "short" }),
      held({ symbol: "NVDA270219C00120000", market_value: 300, qty: 1, side: "long" }),
      held({ symbol: "NVDA270219C00130000", market_value: -210, qty: -1, side: "short" }),
    ],
    37.4,
  );
  assert.equal(mix.stocks, 121.5);
  assert.equal(mix.spreads, 210);
  assert.equal(mix.cash, 37.4);
});

test("position tabs split stocks, options, ETFs, and crypto", () => {
  assert.equal(positionTab({ symbol: "META" }), "stocks");
  assert.equal(positionTab({ symbol: "NVDA" }), "stocks");
  assert.equal(positionTab({ symbol: "VTI" }), "etfs");
  assert.equal(positionTab({ symbol: "QQQ" }), "etfs");
  assert.equal(positionTab({ symbol: "SCHD" }), "etfs");
  assert.equal(positionTab({ symbol: "XYZ", name: "Example ETF Trust" }), "etfs");
  assert.equal(positionTab({ symbol: "ABC", asset_class: "stock_fund" }), "etfs");
  assert.equal(positionTab({ symbol: "CSCO270416C00110500" }), "options");
  assert.equal(positionTab({ symbol: "BTCUSD" }), "crypto");
  assert.equal(positionTab({ symbol: "ETHUSD" }), "crypto");
  assert.equal(positionTab({ symbol: "SOLUSD" }), "crypto");
  assert.equal(positionTab({ symbol: "DOGEUSD" }), "crypto");
  assert.equal(positionTab({ symbol: "BTC/USD" }), "crypto");
  assert.equal(positionTab({ symbol: "AAA", asset_class: "crypto" }), "crypto");
  assert.equal(defaultPositionTab({ stocks: 2, options: 1, etfs: 3, crypto: 0 }), "stocks");
  assert.equal(defaultPositionTab({ stocks: 0, options: 1, etfs: 3, crypto: 0 }), "options");
  assert.equal(defaultPositionTab({ stocks: 0, options: 0, etfs: 0, crypto: 2 }), "crypto");
  assert.equal(defaultPositionTab({ stocks: 0, options: 0, etfs: 0, crypto: 0 }), "stocks");
});
