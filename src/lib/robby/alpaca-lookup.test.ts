import assert from "node:assert/strict";
import test from "node:test";
import { getAlpacaBars, getAlpacaMarketNews, type AlpacaChatLookup } from "./alpaca-lookup";

function lookup(overrides: Partial<AlpacaChatLookup> = {}): AlpacaChatLookup & { barCalls: string[]; newsCalls: string[][] } {
  const barCalls: string[] = [];
  const newsCalls: string[][] = [];
  return {
    barCalls,
    newsCalls,
    configured: () => true,
    async bars(symbol, range) {
      barCalls.push(`${symbol}:${range}`);
      return [
        { t: "2026-12-16T14:30:00Z", c: 180 },
        { t: "2026-12-16T15:30:00Z", c: 183 },
        { t: "2026-12-16T16:00:00Z", c: 182 },
      ];
    },
    async news(tickers) {
      newsCalls.push(tickers);
      return [
        { headline: "IBM wins contract", summary: "A lead, not a filing.", source: "Example", url: "https://news.example/ibm", symbols: ["IBM"], created_at: "2026-12-16T15:00:00Z" },
        { headline: "Market wraps", summary: "Broader tape.", source: "Example", url: null, symbols: ["SPY"], created_at: "2026-12-16T14:00:00Z" },
      ];
    },
    async lastPrice() {
      return 182.5;
    },
    ...overrides,
  };
}

test("Alpaca bars summarize IEX price action for a cross-check", async () => {
  const alpaca = lookup();
  const result = await getAlpacaBars(alpaca, { symbol: "ibm", range: "1W" });
  assert.equal(result.ok, true);
  assert.equal(result.source, "alpaca");
  assert.equal(result.feed, "iex");
  assert.equal(result.symbol, "IBM");
  assert.equal(result.lastPrice, 182.5);
  assert.deepEqual(alpaca.barCalls, ["IBM:1W"]);
  const trend = result.trend as { firstClose: number; lastClose: number; high: number; low: number; change: number };
  assert.equal(trend.firstClose, 180);
  assert.equal(trend.lastClose, 182);
  assert.equal(trend.high, 183);
  assert.equal(trend.low, 180);
  assert.equal(trend.change, 2);
  assert.match(String(result.note), /Cross-check/);
  assert.match(String(result.note), /only source of truth/);
});

test("Alpaca bars degrade cleanly when keys are missing, the symbol is bad, or the feed fails", async () => {
  const missing = await getAlpacaBars(lookup({ configured: () => false }), { symbol: "IBM" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, "alpaca_not_configured");

  const bad = await getAlpacaBars(lookup(), { symbol: "BTC/USD" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "invalid_symbol");

  const range = await getAlpacaBars(lookup(), { symbol: "IBM", range: "2D" });
  assert.equal(range.ok, false);
  assert.equal(range.error, "invalid_range");

  const failed = await getAlpacaBars(
    lookup({
      bars: async () => {
        throw new Error("alpaca down");
      },
    }),
    { symbol: "IBM" },
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.error, "alpaca_upstream");
});

test("Alpaca news can be ticker-scoped or general and stays a lead", async () => {
  const alpaca = lookup();
  const scoped = await getAlpacaMarketNews(alpaca, { tickers: ["ibm"], limit: 5 });
  assert.equal(scoped.ok, true);
  assert.deepEqual(alpaca.newsCalls[0], ["IBM"]);
  assert.equal((scoped.items as { headline: string }[]).length, 1);
  assert.equal((scoped.items as { headline: string }[])[0]?.headline, "IBM wins contract");
  assert.match(String(scoped.note), /lead, not a fact/);

  const general = await getAlpacaMarketNews(alpaca, {});
  assert.equal((general.items as unknown[]).length, 2);
  assert.deepEqual(alpaca.newsCalls[1], []);
});

test("Alpaca news reports a missing key without throwing", async () => {
  const result = await getAlpacaMarketNews(lookup({ configured: () => false }), { tickers: ["IBM"] });
  assert.equal(result.ok, false);
  assert.equal(result.error, "alpaca_not_configured");
  assert.match(String(result.message), /Alpaca/);
});
