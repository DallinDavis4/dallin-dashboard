import { normalizeSymbol } from "@/lib/alphavantage/params";
import { RANGES, type Range } from "@/lib/portfolio";

export type AlpacaChatBar = { t: string; c: number };

export type AlpacaChatNews = {
  headline: string;
  summary: string;
  source: string;
  url: string | null;
  symbols: string[];
  created_at: string;
};

export interface AlpacaChatLookup {
  configured: () => boolean;
  bars: (symbol: string, range: Range) => Promise<AlpacaChatBar[]>;
  news: (tickers: string[]) => Promise<AlpacaChatNews[]>;
  lastPrice: (symbol: string) => Promise<number | null>;
}

type AlpacaChatError = {
  ok: false;
  error: string;
  message: string;
};

const ERRORS: Record<string, string> = {
  alpaca_not_configured: "Alpaca market data is not configured. Bars and Alpaca news are unavailable until the Alpaca keys are set on the server.",
  invalid_symbol: "Use a ticker like IBM or BRK.B.",
  invalid_range: "Range must be 1D, 1W, 1M, 3M, 1Y, or ALL.",
  alpaca_upstream: "Alpaca did not return usable market data.",
  too_many_tickers: "Alpaca news lookup accepts at most 8 tickers.",
};

function fail(code: string): AlpacaChatError {
  return { ok: false, error: code, message: ERRORS[code] ?? "Alpaca lookup failed." };
}

function parseSymbol(raw: string): string | AlpacaChatError {
  try {
    return normalizeSymbol(raw);
  } catch {
    return fail("invalid_symbol");
  }
}

function sampleBars(bars: AlpacaChatBar[], cap: number): AlpacaChatBar[] {
  if (bars.length <= cap) return bars;
  const out: AlpacaChatBar[] = [];
  const last = bars.length - 1;
  for (let i = 0; i < cap; i++) {
    const index = Math.round((i * last) / (cap - 1));
    const bar = bars[index];
    if (bar && out[out.length - 1] !== bar) out.push(bar);
  }
  return out;
}

function trend(bars: AlpacaChatBar[]) {
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (!first || !last) return null;
  let high = first.c;
  let low = first.c;
  for (const bar of bars) {
    if (bar.c > high) high = bar.c;
    if (bar.c < low) low = bar.c;
  }
  const change = last.c - first.c;
  return {
    firstClose: first.c,
    lastClose: last.c,
    high,
    low,
    change,
    changePercent: first.c !== 0 ? (change / first.c) * 100 : null,
    firstAt: first.t,
    lastAt: last.t,
  };
}

/** Recent Alpaca IEX bars and last trade, summarized so Robby can cross-check a quote or trend. */
export async function getAlpacaBars(
  lookup: AlpacaChatLookup,
  input: { symbol: string; range?: string },
): Promise<Record<string, unknown>> {
  if (!lookup.configured()) return fail("alpaca_not_configured");
  const symbol = parseSymbol(input.symbol);
  if (typeof symbol !== "string") return symbol;
  const range = (input.range ?? "1W").toUpperCase();
  if (!RANGES.includes(range as Range)) return fail("invalid_range");
  try {
    const [bars, lastPrice] = await Promise.all([lookup.bars(symbol, range as Range), lookup.lastPrice(symbol)]);
    const summary = trend(bars);
    return {
      ok: true,
      source: "alpaca",
      feed: "iex",
      symbol,
      range,
      lastPrice,
      barCount: bars.length,
      trend: summary,
      bars: sampleBars(bars, 24),
      note: "Alpaca IEX bars are one price-action lead. Cross-check them against Alpha Vantage and do not treat either feed as the only source of truth.",
    };
  } catch {
    return fail("alpaca_upstream");
  }
}

/** Alpaca headlines for named tickers, or the broader market when tickers are omitted. */
export async function getAlpacaMarketNews(
  lookup: AlpacaChatLookup,
  input: { tickers?: string[]; limit?: number } = {},
): Promise<Record<string, unknown>> {
  if (!lookup.configured()) return fail("alpaca_not_configured");
  const tickers: string[] = [];
  for (const raw of input.tickers ?? []) {
    const symbol = parseSymbol(raw);
    if (typeof symbol !== "string") return symbol;
    if (!tickers.includes(symbol)) tickers.push(symbol);
  }
  if (tickers.length > 8) return fail("too_many_tickers");
  const limit = input.limit == null ? 8 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 15) {
    return { ok: false, error: "invalid_limit", message: "News lookup limit must be an integer from 1 to 15." };
  }
  try {
    const raw = await lookup.news(tickers);
    const matched =
      tickers.length === 0 ? raw : raw.filter((item) => item.symbols.some((symbol) => tickers.includes(symbol.toUpperCase())));
    const items = matched.slice(0, limit).map((item) => ({
      headline: item.headline,
      summary: item.summary,
      source: item.source,
      url: item.url,
      symbols: item.symbols,
      created_at: item.created_at,
    }));
    return {
      ok: true,
      source: "alpaca",
      tickers,
      items,
      note: "Alpaca news is a lead, not a fact. Cross-check headlines against Alpha Vantage sentiment and primary sources such as filings or earnings releases.",
    };
  } catch {
    return fail("alpaca_upstream");
  }
}
