import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { AvUnavailable, type LoadResult } from "@/lib/alphavantage/types";
import {
  AV_CHAT_SYMBOL,
  avChatUrl,
  getEarningsIntel,
  getInsiderActivity,
  getMacroIndicator,
  getMarketMovers,
  getNewsSentiment,
  getOptionsSentiment,
  getTechnicalIndicator,
  lookupTicker,
  type AvChatKind,
  type AvChatLookup,
} from "./av-lookup";
import { robbyInstructions } from "./prompt";

function ok(body: Record<string, unknown>): LoadResult {
  return { ok: true, status: 200, body: { source: "alpha_vantage", cached: true, stale: false, fetched_at: "2026-12-16T15:00:00.000Z", ...body } };
}

function err(status: number, error: string, extra: Record<string, unknown> = {}): LoadResult {
  return { ok: false, status, body: { error, source: "alpha_vantage", ...extra } };
}

function lookup(handlers: Partial<Record<AvChatKind, (params?: Record<string, string>) => Promise<LoadResult> | LoadResult>>, configured = true): AvChatLookup & { calls: { kind: AvChatKind; params?: Record<string, string> }[] } {
  const calls: { kind: AvChatKind; params?: Record<string, string> }[] = [];
  return {
    calls,
    configured: () => configured,
    async run(kind, params) {
      calls.push({ kind, params });
      const handler = handlers[kind];
      if (!handler) throw new Error(`unexpected ${kind}`);
      return handler(params);
    },
  };
}

const ibmQuote = ok({
  symbol: "IBM",
  quote: { symbol: "IBM", price: 182.79, change: -0.3, changePercent: -0.1639, volume: 3_100_000, latestTradingDay: "2026-12-16" },
});

const ibmOverview = ok({
  symbol: "IBM",
  overview: {
    symbol: "IBM",
    name: "International Business Machines",
    marketCapitalization: 180_000_000_000,
    peRatio: 22.4,
    eps: 8.15,
    dividendYield: 0.032,
    beta: 0.7,
    analystTargetPrice: 210,
    "52WeekHigh": 220,
    "52WeekLow": 140,
    sector: "TECHNOLOGY",
    industry: "INFORMATION TECHNOLOGY SERVICES",
    description: "do not send the long company description to the model",
  },
});

test("chat ticker rule matches the Alpha Vantage quote route", () => {
  assert.equal(AV_CHAT_SYMBOL.test("IBM"), true);
  assert.equal(AV_CHAT_SYMBOL.test("BRK.B"), true);
  assert.equal(AV_CHAT_SYMBOL.test("BTC/USD"), false);
  assert.equal(AV_CHAT_SYMBOL.test("ibm"), false);
});

test("a price check loads only the quote and keeps cache flags", async () => {
  const av = lookup({ quote: () => ibmQuote });
  const result = await lookupTicker(av, { symbol: "ibm" });
  assert.equal(result.ok, true);
  assert.equal(av.calls.length, 1);
  assert.equal(av.calls[0]?.kind, "quote");
  assert.equal(av.calls[0]?.params?.symbol, "IBM");
  const quote = result.quote as { price: number; changePercent: number; volume: number; latestTradingDay: string; fetched_at: string; stale: boolean };
  assert.equal(quote.price, 182.79);
  assert.equal(quote.changePercent, -0.1639);
  assert.equal(quote.volume, 3_100_000);
  assert.equal(quote.latestTradingDay, "2026-12-16");
  assert.equal(quote.fetched_at, "2026-12-16T15:00:00.000Z");
  assert.equal(quote.stale, false);
  assert.equal(result.fundamentals, undefined);
});

test("fundamentals are a second cached call and drop the long overview blob", async () => {
  const av = lookup({ quote: () => ibmQuote, overview: () => ibmOverview });
  const result = await lookupTicker(av, { symbol: "IBM", includeFundamentals: true });
  assert.equal(result.ok, true);
  assert.deepEqual(
    av.calls.map((call) => call.kind),
    ["quote", "overview"],
  );
  const fundamentals = result.fundamentals as { peRatio: number; marketCap: number; week52High: number; analystTarget: number; description?: unknown };
  assert.equal(fundamentals.peRatio, 22.4);
  assert.equal(fundamentals.marketCap, 180_000_000_000);
  assert.equal(fundamentals.week52High, 220);
  assert.equal(fundamentals.analystTarget, 210);
  assert.equal(fundamentals.description, undefined);
});

test("lookupTicker rejects a bad symbol without calling Alpha Vantage", async () => {
  const av = lookup({ quote: () => ibmQuote });
  const result = await lookupTicker(av, { symbol: "BTC/USD" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "invalid_symbol");
  assert.match(String(result.message), /IBM/);
  assert.equal(av.calls.length, 0);
});

test("missing key, daily limit, rate limit, and unknown symbol become structured errors", async () => {
  const missing = await lookupTicker(lookup({}, false), { symbol: "IBM" });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, "alpha_vantage_not_configured");
  assert.match(String(missing.message), /ALPHA_VANTAGE_API_KEY/);

  const daily = await lookupTicker(lookup({ quote: () => err(429, "alpha_vantage_daily_limit") }), { symbol: "IBM" });
  assert.equal(daily.ok, false);
  assert.equal(daily.error, "alpha_vantage_daily_limit");
  assert.match(String(daily.message), /25/);

  const limited = await getMarketMovers(lookup({ movers: () => err(429, "alpha_vantage_rate_limited") }));
  assert.equal(limited.ok, false);
  assert.equal(limited.error, "alpha_vantage_rate_limited");

  const unknown = await lookupTicker(lookup({ quote: () => err(404, "symbol_not_found", { fetched_at: "2026-12-16T15:00:00.000Z", cached: true }) }), { symbol: "NOPE" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error, "symbol_not_found");
});

test("stale cached quotes stay usable and tell Robby they are stale", async () => {
  const av = lookup({
    quote: () =>
      ok({
        symbol: "IBM",
        stale: true,
        stale_reason: "daily_limit",
        quote: { price: 180, change: 1, changePercent: 0.5, volume: 10, latestTradingDay: "2026-12-15" },
      }),
  });
  const result = await lookupTicker(av, { symbol: "IBM" });
  assert.equal(result.ok, true);
  const quote = result.quote as { stale: boolean; stale_reason: string; note: string; price: number };
  assert.equal(quote.stale, true);
  assert.equal(quote.stale_reason, "daily_limit");
  assert.equal(quote.price, 180);
  assert.match(quote.note, /stale/);
  assert.match(quote.note, /daily request limit/);
});

test("a thrown cache miss does not crash the tool", async () => {
  const av = lookup({
    quote: () => {
      throw new AvUnavailable();
    },
  });
  const result = await lookupTicker(av, { symbol: "IBM" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "alpha_vantage_cache_unavailable");
});

test("movers and news stay read-only and news can be general or ticker-scoped", async () => {
  const movers = lookup({
    movers: () =>
      ok({
        lastUpdated: "2026-12-16 16:15:58 US/Eastern",
        topGainers: Array.from({ length: 12 }, (_, i) => ({ ticker: `G${i}`, price: 10, changeAmount: 1, changePercent: 10, volume: 100 })),
        topLosers: [{ ticker: "LOSE", price: 4, changeAmount: -1, changePercent: -20, volume: 50 }],
        mostActivelyTraded: [{ ticker: "SPY", price: 680, changeAmount: 1, changePercent: 0.1, volume: 9_000_000 }],
      }),
  });
  const moved = await getMarketMovers(movers);
  assert.equal(moved.ok, true);
  assert.equal((moved.topGainers as unknown[]).length, 10);
  assert.equal((moved.topLosers as { ticker: string }[])[0]?.ticker, "LOSE");
  assert.equal(moved.stale, false);

  const news = lookup({
    news: (params) =>
      ok({
        tickers: params?.tickers ? params.tickers.split(",") : [],
        items: [{ title: "IBM expands", source: "Example", overallSentimentLabel: "Somewhat-Bullish", tickerSentiment: [{ ticker: "IBM", tickerSentimentLabel: "Somewhat-Bullish" }] }],
      }),
  });
  const general = await getNewsSentiment(news, {});
  assert.equal(general.ok, true);
  assert.equal(news.calls[0]?.params?.tickers, undefined);
  assert.equal(news.calls[0]?.params?.limit, "8");
  const scoped = await getNewsSentiment(news, { tickers: ["msft", "aapl"], limit: 5 });
  assert.equal(scoped.ok, true);
  assert.equal(news.calls[1]?.params?.tickers, "MSFT,AAPL");
  assert.equal((general.items as { overallSentimentLabel: string }[])[0]?.overallSentimentLabel, "Somewhat-Bullish");
});

test("chat lookup URLs reuse the existing Alpha Vantage query parser", () => {
  assert.equal(avChatUrl("quote", { symbol: "IBM" }).searchParams.get("symbol"), "IBM");
  assert.equal(avChatUrl("news", { tickers: "AAPL,MSFT", limit: "8" }).searchParams.get("tickers"), "AAPL,MSFT");
  assert.equal(avChatUrl("indicator", { symbol: "IBM", indicator: "RSI" }).searchParams.get("indicator"), "RSI");
});

test("research chat tools stay on demand and surface premium or quota errors", async () => {
  const av = lookup({
    indicator: () => ok({ symbol: "IBM", indicator: "RSI", readings: [{ date: "2026-12-23", value: 55 }], trend: { direction: "up" } }),
    insider: () => ok({ symbol: "IBM", mode: "insider", rows: [{ date: "2026-12-11", side: "sell", shares: 10 }] }),
    earnings: () => ok({ symbol: "IBM", quarterlyEarnings: Array.from({ length: 12 }, (_, i) => ({ fiscalDateEnding: `2026-0${(i % 9) + 1}-01` })), annualEarnings: [] }),
    macro: () => ok({ indicator: "TREASURY_YIELD", observations: [{ date: "2026-11-01", value: 4.97 }] }),
    options: () => err(403, "alpha_vantage_premium"),
  });
  const rsi = await getTechnicalIndicator(av, { symbol: "ibm", indicator: "RSI" });
  assert.equal(rsi.ok, true);
  assert.equal(av.calls[0]?.kind, "indicator");
  const insider = await getInsiderActivity(av, { symbol: "IBM" });
  assert.equal((insider.rows as unknown[]).length, 1);
  const history = await getEarningsIntel(av, { symbol: "IBM", mode: "history" });
  assert.equal((history.quarterlyEarnings as unknown[]).length, 8);
  const macro = await getMacroIndicator(av, {});
  assert.equal(macro.indicator, "TREASURY_YIELD");
  const options = await getOptionsSentiment(av, { symbol: "IBM" });
  assert.equal(options.ok, false);
  assert.equal(options.error, "alpha_vantage_premium");
  assert.match(String(options.message), /premium/);
  const bad = await getTechnicalIndicator(lookup({}), { symbol: "BTC/USD" });
  assert.equal(bad.error, "invalid_symbol");
});

test("chat instructions treat every market feed as a lead to cross-check", () => {
  const plain = robbyInstructions("Book.");
  assert.doesNotMatch(plain, /lookupTicker/);
  const chat = robbyInstructions("Book.", { desk: "advice" }, { marketLookups: true });
  assert.match(chat, /lookupTicker/);
  assert.match(chat, /includeFundamentals false/);
  assert.match(chat, /25 requests per UTC day/);
  assert.match(chat, /Do not call these tools for greetings/);
  assert.match(chat, /getAlpacaBars/);
  assert.match(chat, /getAlpacaMarketNews/);
  assert.match(chat, /None of them is a single source of truth/);
  assert.match(chat, /when they diverge/);
  assert.match(chat, /primary-source verification/);
  assert.match(chat, /earnings release/);
  assert.match(chat, /webSearch/);
  assert.match(chat, /live internet/);
  assert.match(chat, /search snippet is not that verification/);
  assert.match(chat, /getTechnicalIndicator/);
  assert.match(chat, /getInsiderActivity/);
  assert.match(chat, /getEarningsIntel/);
  assert.match(chat, /getMacroIndicator/);
  assert.match(chat, /getOptionsSentiment/);
  assert.match(chat, /Do not fire several Alpha Vantage lookups at once/);
  const alpaca = robbyInstructions("Live book.", { desk: "alpaca", slot: "100k", account: "alpaca_paper" }, { marketLookups: true });
  assert.match(alpaca, /getMarketMovers/);
  assert.match(alpaca, /getNewsSentiment/);
  assert.match(alpaca, /single source of truth/);
});

test("Ask Robby chat wires Alpha Vantage and Alpaca read-only tools and leaves the voice relay alone", async () => {
  const root = path.resolve("src");
  const route = await readFile(path.join(root, "app/api/robby/chat/route.ts"), "utf8");
  const relay = await readFile(path.join(root, "app/api/robby/relay/route.ts"), "utf8");
  const tools = await readFile(path.join(root, "lib/robby/chat-tools.ts"), "utf8");
  assert.match(route, /marketLookupTools/);
  assert.match(route, /marketLookups: true/);
  assert.match(route, /isStepCount\(10\)/);
  assert.match(route, /proposeIdeaToolFor/);
  assert.match(route, /webSearchTool/);
  assert.doesNotMatch(route, /placeOrder|cancelOrder|approveOwned/);
  assert.match(tools, /gateway\.tools\.perplexitySearch/);
  assert.match(tools, /runAlphaVantage/);
  assert.match(tools, /lookupTicker/);
  assert.match(tools, /getMarketMovers/);
  assert.match(tools, /getNewsSentiment/);
  assert.match(tools, /getTechnicalIndicator/);
  assert.match(tools, /getInsiderActivity/);
  assert.match(tools, /getEarningsIntel/);
  assert.match(tools, /getMacroIndicator/);
  assert.match(tools, /getOptionsSentiment/);
  assert.match(tools, /getAlpacaBars/);
  assert.match(tools, /getAlpacaMarketNews/);
  assert.match(tools, /getBars/);
  assert.match(tools, /getNews/);
  assert.doesNotMatch(tools, /fetchAlphaVantage/);
  assert.doesNotMatch(tools, /\bplaceOrder\b|\bcancelOrder\b/);
  assert.doesNotMatch(relay, /marketLookupTools/);
});
