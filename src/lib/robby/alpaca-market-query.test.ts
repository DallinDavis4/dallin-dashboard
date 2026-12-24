import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { moversTop, optionsSearch, parseOptionsQuery, parseScreenerQuery } from "./alpaca-market-query";

function url(path: string): URL {
  return new URL(path, "https://dashboard.example");
}

describe("alpaca options query", () => {
  it("requires a trimmed uppercase underlying ticker", () => {
    assert.deepEqual(parseOptionsQuery(url("/options")), { ok: false, error: "symbol is required" });
    assert.deepEqual(parseOptionsQuery(url("/options?symbol=")), { ok: false, error: "symbol is required" });
    assert.deepEqual(parseOptionsQuery(url("/options?symbol=nvda%20")), {
      ok: true,
      value: {
        symbol: "NVDA",
        feed: "indicative",
        type: undefined,
        expiration_date: undefined,
        expiration_date_gte: undefined,
        expiration_date_lte: undefined,
        strike_price_gte: undefined,
        strike_price_lte: undefined,
        limit: 100,
        page_token: undefined,
      },
    });
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA261218C00100000")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=BRK.B")).ok, true);
  });

  it("forwards optional filters and caps limit at 1000", () => {
    const parsed = parseOptionsQuery(
      url(
        "/options?symbol=NVDA&feed=opra&type=put&expiration_date_gte=2026-12-01&expiration_date_lte=2027-01-15&strike_price_gte=100&strike_price_lte=150.5&limit=5000&page_token=abc",
      ),
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.feed, "opra");
    assert.equal(parsed.value.type, "put");
    assert.equal(parsed.value.limit, 1000);
    assert.equal(
      optionsSearch(parsed.value),
      "feed=opra&limit=1000&type=put&expiration_date_gte=2026-12-01&expiration_date_lte=2027-01-15&strike_price_gte=100&strike_price_lte=150.5&page_token=abc",
    );
  });

  it("rejects invalid feed, type, dates, strikes, and limit", () => {
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&feed=iex")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&type=straddle")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&expiration_date=12-24-2026")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&expiration_date=2026-02-31")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&strike_price_gte=-1")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&limit=0")).ok, false);
    assert.equal(parseOptionsQuery(url("/options?symbol=NVDA&limit=10.5")).ok, false);
  });
});

describe("alpaca screener query", () => {
  it("defaults to both sections, volume, stocks, and top 20", () => {
    assert.deepEqual(parseScreenerQuery(url("/screener")), {
      ok: true,
      value: { type: "both", by: "volume", market_type: "stocks", top: 20 },
    });
  });

  it("caps top at 50 for movers and 100 for most-actives", () => {
    const movers = parseScreenerQuery(url("/screener?type=movers&top=80"));
    assert.equal(movers.ok, true);
    if (movers.ok) assert.equal(movers.value.top, 50);

    const actives = parseScreenerQuery(url("/screener?type=most-actives&by=trades&top=250"));
    assert.equal(actives.ok, true);
    if (actives.ok) {
      assert.equal(actives.value.top, 100);
      assert.equal(actives.value.by, "trades");
    }

    const both = parseScreenerQuery(url("/screener?type=both&market_type=crypto&top=80"));
    assert.equal(both.ok, true);
    if (both.ok) {
      assert.equal(both.value.top, 80);
      assert.equal(moversTop(both.value), 50);
      assert.equal(both.value.market_type, "crypto");
    }
  });

  it("rejects invalid type, by, market_type, and top", () => {
    assert.equal(parseScreenerQuery(url("/screener?type=gainers")).ok, false);
    assert.equal(parseScreenerQuery(url("/screener?by=notional")).ok, false);
    assert.equal(parseScreenerQuery(url("/screener?market_type=forex")).ok, false);
    assert.equal(parseScreenerQuery(url("/screener?top=0")).ok, false);
  });
});
