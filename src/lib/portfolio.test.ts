import assert from "node:assert/strict";
import test from "node:test";
import { changeFrom, describeHolding, historyPoints, nextPill } from "./portfolio";

test("history drops empty slots and the unfunded zero start", () => {
  const pts = historyPoints({ timestamp: [1, 2, 3, 4, 5], equity: [0, null, 100, 0, 110] });
  assert.deepEqual(
    pts.map((p) => p.v),
    [100, 0, 110],
  );
  assert.equal(pts[0].t, new Date(3000).toISOString());
  assert.deepEqual(historyPoints({}), []);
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
  assert.equal(opt.subtitle, "2 contracts · exp 4/16/27");
  assert.equal(opt.chartSymbol, "CSCO");
  assert.equal(describeHolding({ symbol: "SPY270116P00500000", qty: -1, side: "short" }).subtitle, "1 contract short · exp 1/16/27");
});

test("the row pill cycles through its views", () => {
  assert.equal(nextPill("price"), "today");
  assert.equal(nextPill("equity"), "price");
});
