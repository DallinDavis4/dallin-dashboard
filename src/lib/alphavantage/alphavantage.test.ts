import assert from "node:assert/strict";
import test from "node:test";
import { avCacheKey, camelKey, classifyBody, cooldownMs, parseAvScalar, parseCsv, redact } from "./keys";
import { loadCached } from "./load";
import { createMemoryStore } from "./memory";
import { normalizeAv } from "./normalize";
import { queryFor } from "./params";
import { AV_TTL_MS, type AvFn, type FetchResult } from "./types";

const T0 = Date.parse("2026-12-16T15:00:00.000Z");

test("numbered and Pascal keys become camelCase", () => {
  assert.equal(camelKey("05. price"), "price");
  assert.equal(camelKey("10. change percent"), "changePercent");
  assert.equal(camelKey("3. Last Refreshed"), "lastRefreshed");
  assert.equal(camelKey("PERatio"), "peRatio");
  assert.equal(camelKey("MarketCapitalization"), "marketCapitalization");
  assert.equal(camelKey("EPS"), "eps");
  assert.equal(camelKey("EBITDA"), "ebitda");
  assert.equal(camelKey("52WeekHigh"), "52WeekHigh");
  assert.equal(camelKey("200DayMovingAverage"), "200DayMovingAverage");
  assert.equal(camelKey("ReturnOnEquityTTM"), "returnOnEquityTtm");
  assert.equal(camelKey("time_published"), "timePublished");
  assert.equal(parseAvScalar("32.3596%"), 32.3596);
  assert.equal(parseAvScalar("None"), null);
  assert.equal(parseAvScalar("-0.3000"), -0.3);
});

test("cache keys sort params and drop the api key", () => {
  assert.equal(avCacheKey("GLOBAL_QUOTE", { symbol: "IBM", apikey: "secret" }), "GLOBAL_QUOTE|symbol=IBM");
  assert.equal(avCacheKey("NEWS_SENTIMENT", { topics: "finance", limit: "15", tickers: "AAPL" }), avCacheKey("NEWS_SENTIMENT", { tickers: "AAPL", limit: "15", topics: "finance" }));
});

test("rate-limit notes are not treated as quotes", () => {
  assert.equal(classifyBody({ Note: "Thank you for using Alpha Vantage! Our standard API call frequency is 1 call per second." }).kind, "rate_limit");
  assert.equal(classifyBody({ Information: "Thank you for using Alpha Vantage! Please spread out your requests." }).kind, "rate_limit");
  assert.equal(classifyBody({ "Error Message": "Invalid API call." }).kind, "error");
  assert.equal(classifyBody({ Information: "This is a premium endpoint. Please subscribe to a premium plan." }).kind, "premium");
  assert.equal(classifyBody({ "Global Quote": { "05. price": "10" } }).kind, "data");
  assert.equal(classifyBody({ "Meta Data": { "1: Symbol": "IBM" }, "Technical Analysis: RSI": { "2026-12-23": { RSI: "55" } } }).kind, "data");
  assert.equal(classifyBody({ "Meta Data": { "1. Information": "Daily Prices" }, "Time Series (Daily)": {} }).kind, "data");
  assert.ok(cooldownMs("25 requests per day", T0) > 60_000);
  assert.equal(cooldownMs("1 call per second", T0), 60_000);
});

test("secrets are stripped before anything is logged", () => {
  const secret = "alpha-key-value";
  assert.equal(redact(`failed https://www.alphavantage.co/query?function=GLOBAL_QUOTE&apikey=${secret}`, secret), "failed https://www.alphavantage.co/query?function=GLOBAL_QUOTE&apikey=redacted");
  assert.equal(redact(`key ${secret} leaked`, secret).includes(secret), false);
});

test("quote, news, and movers normalize to camelCase", () => {
  const quote = normalizeAv(
    "GLOBAL_QUOTE",
    { "Global Quote": { "01. symbol": "IBM", "05. price": "182.7900", "09. change": "-0.3000", "10. change percent": "-0.1639%" } },
    undefined,
    { symbol: "IBM" },
  );
  assert.equal(quote.ok, true);
  if (quote.ok) {
    const inner = quote.data.quote as { price: number; change: number; changePercent: number };
    assert.equal(inner.price, 182.79);
    assert.equal(inner.change, -0.3);
    assert.equal(inner.changePercent, -0.1639);
  }

  const news = normalizeAv(
    "NEWS_SENTIMENT",
    {
      feed: [
        {
          title: "IBM expands",
          url: "https://news.example/ibm",
          source: "Example",
          time_published: "20261216T150000",
          summary: "leave this out",
          overall_sentiment_score: 0.21,
          overall_sentiment_label: "Somewhat-Bullish",
          ticker_sentiment: [{ ticker: "IBM", relevance_score: "0.8", ticker_sentiment_score: "0.2", ticker_sentiment_label: "Somewhat-Bullish" }],
        },
      ],
    },
    undefined,
    { limit: "15", sort: "LATEST", tickers: "IBM" },
  );
  assert.equal(news.ok, true);
  if (news.ok) {
    const item = (news.data.items as Record<string, unknown>[])[0];
    assert.deepEqual(Object.keys(item).sort(), ["overallSentimentLabel", "overallSentimentScore", "source", "tickerSentiment", "timePublished", "title", "url"]);
    assert.equal(item.timePublished, "2026-12-16T15:00:00");
    assert.equal((item.tickerSentiment as { ticker: string }[])[0].ticker, "IBM");
  }

  const movers = normalizeAv(
    "TOP_GAINERS_LOSERS",
    {
      last_updated: "2026-12-16 16:15:58 US/Eastern",
      top_gainers: [{ ticker: "NVAX", price: "11.78", change_amount: "2.88", change_percentage: "32.3596%", volume: "100" }],
      top_losers: [],
      most_actively_traded: [],
    },
    undefined,
    {},
  );
  assert.equal(movers.ok, true);
  if (movers.ok) assert.equal((movers.data.topGainers as { changePercent: number }[])[0].changePercent, 32.3596);
});

test("earnings calendar CSV becomes rows and an empty quote is not a price", () => {
  const csv = "symbol,name,reportDate,fiscalDateEnding,estimate,currency\nIBM,International Business Machines,2026-07-24,2026-06-30,2.17,USD\n";
  const calendar = normalizeAv("EARNINGS_CALENDAR", null, csv, { horizon: "3month", symbol: "IBM" });
  assert.equal(calendar.ok, true);
  if (calendar.ok) {
    const row = (calendar.data.earnings as { estimate: number; reportDate: string }[])[0];
    assert.equal(row.estimate, 2.17);
    assert.equal(row.reportDate, "2026-07-24");
  }
  const missing = normalizeAv("GLOBAL_QUOTE", { "Global Quote": {} }, undefined, { symbol: "NOPE" });
  assert.equal(missing.ok, false);
});

test("a fresh cache does not call Alpha Vantage", async () => {
  const store = createMemoryStore();
  let calls = 0;
  const fetchAv = async (): Promise<FetchResult> => {
    calls += 1;
    return { httpStatus: 200, body: { "Global Quote": { "01. symbol": "IBM", "05. price": "10" } } };
  };
  const now = T0;
  const once = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now });
  const twice = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now });
  assert.equal(calls, 1);
  assert.equal(once.body.cached, false);
  assert.equal(twice.body.cached, true);
  assert.equal(twice.body.stale, false);
  assert.equal((await store.usage(now)).used, 1);
  assert.equal(twice.body.source, "alpha_vantage");
});

test("a rate-limit note is not cached as success and the previous quote is served stale", async () => {
  const store = createMemoryStore();
  let calls = 0;
  const fetchAv = async (): Promise<FetchResult> => {
    calls += 1;
    if (calls === 1) return { httpStatus: 200, body: { "Global Quote": { "01. symbol": "IBM", "05. price": "10" } } };
    return { httpStatus: 200, body: { Note: "Thank you for using Alpha Vantage! Our standard API call frequency is 1 call per second." } };
  };
  let now = T0;
  await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep: async (ms) => { now += ms; } });
  now += AV_TTL_MS.GLOBAL_QUOTE + 1;
  const stale = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep: async (ms) => { now += ms; } });
  assert.equal(stale.status, 200);
  assert.equal(stale.body.stale, true);
  assert.equal(stale.body.stale_reason, "rate_limited");
  assert.equal((stale.body.quote as { price: number }).price, 10);
  const again = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep: async (ms) => { now += ms; } });
  assert.equal(calls, 2);
  assert.equal(again.body.cached, true);
  const row = await store.get("GLOBAL_QUOTE|symbol=IBM");
  assert.equal(row?.payload.error, undefined);
  assert.equal((row?.payload.quote as { price: number }).price, 10);
});

test("the daily cap serves a stale quote and does not call again", async () => {
  const store = createMemoryStore({ limit: 1 });
  let calls = 0;
  const fetchAv = async (_fn: AvFn, params: Record<string, string>): Promise<FetchResult> => {
    calls += 1;
    return { httpStatus: 200, body: { "Global Quote": { "01. symbol": params.symbol, "05. price": "10" } } };
  };
  let now = T0;
  const sleep = async (ms: number) => { now += ms; };
  await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep });
  now += 2000;
  const blocked = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "AAPL" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error, "alpha_vantage_daily_limit");
  now += AV_TTL_MS.GLOBAL_QUOTE + 1;
  const stale = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep });
  assert.equal(stale.body.stale, true);
  assert.equal(stale.body.stale_reason, "daily_limit");
  assert.equal(calls, 1);
});

test("two calls inside one second wait, then both count", async () => {
  const store = createMemoryStore();
  let calls = 0;
  const fetchAv = async (): Promise<FetchResult> => {
    calls += 1;
    return { httpStatus: 200, body: calls === 1
      ? { "Global Quote": { "01. symbol": "IBM", "05. price": "10" } }
      : { top_gainers: [], top_losers: [], most_actively_traded: [], last_updated: "now" } };
  };
  let now = T0;
  const sleep = async (ms: number) => { now += ms; };
  await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "IBM" }, store, fetchAv, normalize: normalizeAv, now: () => now, sleep });
  await loadCached({ fn: "TOP_GAINERS_LOSERS", params: {}, store, fetchAv, normalize: normalizeAv, now: () => now, sleep });
  assert.equal(calls, 2);
  assert.equal((await store.usage(now)).used, 2);
  assert.ok(now - T0 >= 1000);
});

test("query strings reject a missing symbol and sort news tickers", () => {
  assert.throws(() => queryFor("quote", new URL("https://x.test/quote")), /symbol_required/);
  assert.throws(() => queryFor("quote", new URL("https://x.test/quote?symbol=!!!")), /invalid_symbol/);
  const news = queryFor("news", new URL("https://x.test/news?tickers=msft,aapl&topics=technology"));
  assert.equal(news.params.tickers, "AAPL,MSFT");
  assert.equal(news.params.topics, "technology");
  assert.equal(news.params.apikey, undefined);
  const daily = queryFor("daily", new URL("https://x.test/daily?symbol=spy"));
  assert.equal(daily.params.outputsize, "compact");
});

test("research queries stay on free-tier functions and reject premium indicators", () => {
  const rsi = queryFor("indicator", new URL("https://x.test/indicator?symbol=ibm&indicator=rsi"));
  assert.equal(rsi.fn, "RSI");
  assert.equal(rsi.params.interval, "daily");
  assert.equal(rsi.params.time_period, "14");
  assert.equal(rsi.params.series_type, "close");
  const atr = queryFor("indicator", new URL("https://x.test/indicator?symbol=IBM&indicator=ATR&interval=weekly&time_period=20"));
  assert.equal(atr.fn, "ATR");
  assert.equal(atr.params.series_type, undefined);
  assert.throws(() => queryFor("indicator", new URL("https://x.test/indicator?symbol=IBM&indicator=MACD")), /invalid_indicator/);
  assert.equal(queryFor("insider", new URL("https://x.test/insider?symbol=IBM")).fn, "INSIDER_TRANSACTIONS");
  assert.equal(queryFor("insider", new URL("https://x.test/insider?symbol=IBM&mode=congress")).fn, "CONGRESS_TRADES");
  assert.equal(queryFor("earnings-intel", new URL("https://x.test/earnings-intel?symbol=IBM&mode=estimates")).fn, "EARNINGS_ESTIMATES");
  assert.equal(queryFor("earnings-intel", new URL("https://x.test/earnings-intel?symbol=IBM&mode=transcript&quarter=2026Q3")).params.quarter, "2026Q3");
  assert.throws(() => queryFor("earnings-intel", new URL("https://x.test/earnings-intel?symbol=IBM&mode=transcript")), /invalid_quarter/);
  const macro = queryFor("macro", new URL("https://x.test/macro"));
  assert.equal(macro.fn, "TREASURY_YIELD");
  assert.equal(macro.params.maturity, "10year");
  assert.equal(queryFor("options", new URL("https://x.test/options?symbol=NVDA&metric=volume_oi")).fn, "REALTIME_VOLUME_OPEN_INTEREST_RATIO");
});

test("research payloads are trimmed before they reach chat", () => {
  const rsi = normalizeAv(
    "RSI",
    {
      "Meta Data": { "1: Symbol": "IBM", "3: Last Refreshed": "2026-12-23", "4: Interval": "daily", "5: Time Period": 14 },
      "Technical Analysis: RSI": Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, "0")}`, { RSI: String(40 + i) }])),
    },
    undefined,
    { symbol: "IBM", interval: "daily", time_period: "14" },
  );
  assert.equal(rsi.ok, true);
  if (rsi.ok) assert.equal((rsi.data.readings as unknown[]).length, 10);

  const insider = normalizeAv(
    "INSIDER_TRANSACTIONS",
    { data: Array.from({ length: 15 }, (_, i) => ({ transaction_date: `2026-12-${String(i + 1).padStart(2, "0")}`, executive: "A", acquisition_or_disposal: i % 2 ? "S" : "P", shares: "10" })) },
    undefined,
    { symbol: "IBM" },
  );
  assert.equal(insider.ok, true);
  if (insider.ok) {
    assert.equal((insider.data.rows as { side: string }[]).length, 10);
    assert.equal((insider.data.rows as { date: string; side: string }[])[0]?.date, "2026-12-15");
    assert.equal((insider.data.rows as { side: string }[])[0]?.side, "buy");
  }

  const transcript = normalizeAv(
    "EARNINGS_CALL_TRANSCRIPT",
    { symbol: "IBM", quarter: "2024Q1", transcript: Array.from({ length: 12 }, (_, i) => ({ speaker: "CEO", title: "CEO", sentiment: "0.5", content: `Turn ${i} ${"word ".repeat(80)}` })) },
    undefined,
    { symbol: "IBM", quarter: "2024Q1" },
  );
  assert.equal(transcript.ok, true);
  if (transcript.ok) {
    assert.equal(transcript.data.truncated, true);
    assert.ok((transcript.data.highlights as unknown[]).length <= 8);
  }

  const volume = normalizeAv(
    "REALTIME_VOLUME_OPEN_INTEREST_RATIO",
    { symbol: "NVDA", data: [{ contractID: "A", expiration: "2026-12-24", strike: "100", type: "call", volume_open_interest_ratio: "2.5" }, { contractID: "B", expiration: "2026-12-24", strike: "90", type: "put", volume_open_interest_ratio: "9" }] },
    undefined,
    { symbol: "NVDA" },
  );
  assert.equal(volume.ok, true);
  if (volume.ok) assert.equal((volume.data.highest as { contract: string }[])[0]?.contract, "B");
});

test("a premium notice is not cached as success", async () => {
  const store = createMemoryStore();
  const fetchAv = async (): Promise<FetchResult> => ({ httpStatus: 200, body: { Information: "This is a premium endpoint. Please subscribe to any premium membership plan." } });
  const result = await loadCached({ fn: "RSI", params: { symbol: "IBM", interval: "daily", time_period: "14", series_type: "close" }, store, fetchAv, normalize: normalizeAv, now: () => T0 });
  assert.equal(result.status, 403);
  assert.equal(result.body.error, "alpha_vantage_premium");
  assert.equal((await store.usage(T0)).used, 1);
});

test("an unknown symbol is remembered so a repeat does not spend another request", async () => {
  const store = createMemoryStore();
  let calls = 0;
  const fetchAv = async (): Promise<FetchResult> => {
    calls += 1;
    return { httpStatus: 200, body: { "Global Quote": {} } };
  };
  const now = T0;
  const first = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "NOPE" }, store, fetchAv, normalize: normalizeAv, now: () => now });
  const second = await loadCached({ fn: "GLOBAL_QUOTE", params: { symbol: "NOPE" }, store, fetchAv, normalize: normalizeAv, now: () => now });
  assert.equal(first.status, 404);
  assert.equal(second.status, 404);
  assert.equal(second.body.cached, true);
  assert.equal(calls, 1);
});

test("parseCsv keeps a comma inside quotes", () => {
  const rows = parseCsv('symbol,name\nIBM,"International, Business"\n');
  assert.equal(rows[1][1], "International, Business");
});
