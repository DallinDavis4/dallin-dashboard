import { normalizeSymbol } from "@/lib/alphavantage/params";
import { AvInput, AvUnavailable, type LoadResult } from "@/lib/alphavantage/types";

/** Same ticker rule as `/api/trading/alphavantage/quote`. */
export const AV_CHAT_SYMBOL = /^[A-Z][A-Z0-9.-]{0,11}$/;

export type AvChatKind = "quote" | "overview" | "movers" | "news";

export type AvChatRun = (kind: AvChatKind, params?: Record<string, string>) => Promise<LoadResult>;

export interface AvChatLookup {
  configured: () => boolean;
  run: AvChatRun;
}

export type AvChatError = {
  ok: false;
  error: string;
  message: string;
  stale?: boolean;
  fetched_at?: string;
  cached?: boolean;
};

type QuoteOk = {
  ok: true;
  symbol: string;
  price: unknown;
  change: unknown;
  changePercent: unknown;
  volume: unknown;
  latestTradingDay: unknown;
  fetched_at: unknown;
  cached: unknown;
  stale: unknown;
  stale_reason?: unknown;
  note?: string;
};

type FundamentalsOk = {
  ok: true;
  symbol: string;
  name: unknown;
  marketCap: unknown;
  peRatio: unknown;
  eps: unknown;
  dividendYield: unknown;
  beta: unknown;
  analystTarget: unknown;
  week52High: unknown;
  week52Low: unknown;
  sector: unknown;
  industry: unknown;
  fetched_at: unknown;
  cached: unknown;
  stale: unknown;
  stale_reason?: unknown;
  note?: string;
};

const ERROR_MESSAGES: Record<string, string> = {
  alpha_vantage_not_configured:
    "Alpha Vantage is not configured. Live quotes, fundamentals, movers, and news sentiment are unavailable until ALPHA_VANTAGE_API_KEY is set on the server.",
  alpha_vantage_daily_limit:
    "The free Alpha Vantage daily limit of 25 requests is used up, and there is no cached copy to fall back on.",
  alpha_vantage_rate_limited:
    "Alpha Vantage is rate-limiting requests right now, and there is no cached copy to fall back on.",
  alpha_vantage_cache_unavailable:
    "The Alpha Vantage cache is unavailable. The cache migration may not be applied yet.",
  alpha_vantage_upstream: "Alpha Vantage did not return usable market data.",
  symbol_not_found: "Alpha Vantage has no data for that symbol.",
  invalid_symbol: "Use a ticker like IBM or BRK.B.",
  too_many_tickers: "News lookup accepts at most 8 tickers.",
  symbol_required: "A ticker symbol is required.",
  invalid_limit: "News lookup limit must be an integer from 1 to 15.",
};

function messageFor(code: string): string {
  return ERROR_MESSAGES[code] ?? "Alpha Vantage lookup failed.";
}

function staleNote(reason: unknown): string {
  if (reason === "daily_limit") {
    return "This is cached Alpha Vantage data and is stale because the daily request limit was reached.";
  }
  if (reason === "rate_limited" || reason === "pace") {
    return "This is cached Alpha Vantage data and is stale because Alpha Vantage is rate-limiting requests.";
  }
  if (reason === "upstream") {
    return "This is cached Alpha Vantage data and is stale because the latest Alpha Vantage call failed.";
  }
  return "This is cached Alpha Vantage data and may be out of date.";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function fail(code: string, extra?: Partial<AvChatError>): AvChatError {
  return { ok: false, error: code, message: messageFor(code), ...extra };
}

function fromThrown(error: unknown): AvChatError {
  if (error instanceof AvInput) return fail(error.code);
  if (error instanceof AvUnavailable) return fail("alpha_vantage_cache_unavailable");
  if (error instanceof Error && error.name === "AvNotConfigured") return fail("alpha_vantage_not_configured");
  return fail("alpha_vantage_upstream");
}

function fromLoad(result: LoadResult): AvChatError | null {
  if (result.ok) return null;
  const code = typeof result.body.error === "string" ? result.body.error : "alpha_vantage_upstream";
  return fail(code, {
    stale: result.body.stale === true,
    fetched_at: typeof result.body.fetched_at === "string" ? result.body.fetched_at : undefined,
    cached: result.body.cached === true,
  });
}

async function load(lookup: AvChatLookup, kind: AvChatKind, params?: Record<string, string>): Promise<LoadResult | AvChatError> {
  if (!lookup.configured()) return fail("alpha_vantage_not_configured");
  try {
    const result = await lookup.run(kind, params);
    return fromLoad(result) ?? result;
  } catch (error) {
    return fromThrown(error);
  }
}

function isError(value: LoadResult | AvChatError): value is AvChatError {
  return "ok" in value && value.ok === false && "error" in value && "message" in value;
}

function envelopeNote(body: Record<string, unknown>): string | undefined {
  return body.stale === true ? staleNote(body.stale_reason) : undefined;
}

function parseSymbol(raw: string): string | AvChatError {
  try {
    return normalizeSymbol(raw);
  } catch (error) {
    return fromThrown(error);
  }
}

function quoteFrom(body: Record<string, unknown>, symbol: string): QuoteOk {
  const quote = asRecord(body.quote) ?? {};
  return {
    ok: true,
    symbol: typeof body.symbol === "string" ? body.symbol : symbol,
    price: quote.price ?? null,
    change: quote.change ?? null,
    changePercent: quote.changePercent ?? null,
    volume: quote.volume ?? null,
    latestTradingDay: quote.latestTradingDay ?? null,
    fetched_at: body.fetched_at ?? null,
    cached: body.cached ?? false,
    stale: body.stale ?? false,
    ...(body.stale === true && body.stale_reason != null ? { stale_reason: body.stale_reason } : {}),
    ...(envelopeNote(body) ? { note: envelopeNote(body) } : {}),
  };
}

function fundamentalsFrom(body: Record<string, unknown>, symbol: string): FundamentalsOk {
  const overview = asRecord(body.overview) ?? {};
  return {
    ok: true,
    symbol: typeof body.symbol === "string" ? body.symbol : symbol,
    name: overview.name ?? null,
    marketCap: overview.marketCapitalization ?? null,
    peRatio: overview.peRatio ?? null,
    eps: overview.eps ?? null,
    dividendYield: overview.dividendYield ?? null,
    beta: overview.beta ?? null,
    analystTarget: overview.analystTargetPrice ?? null,
    week52High: overview["52WeekHigh"] ?? null,
    week52Low: overview["52WeekLow"] ?? null,
    sector: overview.sector ?? null,
    industry: overview.industry ?? null,
    fetched_at: body.fetched_at ?? null,
    cached: body.cached ?? false,
    stale: body.stale ?? false,
    ...(body.stale === true && body.stale_reason != null ? { stale_reason: body.stale_reason } : {}),
    ...(envelopeNote(body) ? { note: envelopeNote(body) } : {}),
  };
}

function trimMovers(value: unknown, limit: number): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((item) => {
    const row = asRecord(item);
    return row ? [row] : [];
  });
}

/**
 * Quote by default so a price check spends at most one cached Alpha Vantage call.
 * Set includeFundamentals when the question is about valuation, not just the last price.
 */
export async function lookupTicker(
  lookup: AvChatLookup,
  input: { symbol: string; includeFundamentals?: boolean },
): Promise<Record<string, unknown>> {
  const symbol = parseSymbol(input.symbol);
  if (typeof symbol !== "string") return symbol;

  const quoteLoad = await load(lookup, "quote", { symbol });
  const quote = isError(quoteLoad) ? quoteLoad : quoteFrom(quoteLoad.body, symbol);

  if (!input.includeFundamentals) {
    if (!quote.ok) return quote;
    return { ok: true, symbol, quote, includeFundamentals: false };
  }

  const overviewLoad = await load(lookup, "overview", { symbol });
  const fundamentals = isError(overviewLoad) ? overviewLoad : fundamentalsFrom(overviewLoad.body, symbol);
  const ok = quote.ok || fundamentals.ok;
  const notes = [quote.ok ? quote.note : quote.message, fundamentals.ok ? fundamentals.note : fundamentals.message].filter(
    (note): note is string => Boolean(note),
  );
  return {
    ok,
    symbol,
    includeFundamentals: true,
    quote,
    fundamentals,
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    ...(!ok ? { error: quote.ok ? fundamentals.error : quote.error, message: notes.join(" ") || messageFor("symbol_not_found") } : {}),
  };
}

export async function getMarketMovers(lookup: AvChatLookup): Promise<Record<string, unknown>> {
  const loaded = await load(lookup, "movers");
  if (isError(loaded)) return loaded;
  const body = loaded.body;
  return {
    ok: true,
    lastUpdated: body.lastUpdated ?? null,
    topGainers: trimMovers(body.topGainers, 10),
    topLosers: trimMovers(body.topLosers, 10),
    mostActivelyTraded: trimMovers(body.mostActivelyTraded, 10),
    fetched_at: body.fetched_at ?? null,
    cached: body.cached ?? false,
    stale: body.stale ?? false,
    ...(body.stale === true && body.stale_reason != null ? { stale_reason: body.stale_reason } : {}),
    ...(envelopeNote(body) ? { note: envelopeNote(body) } : {}),
  };
}

export async function getNewsSentiment(
  lookup: AvChatLookup,
  input: { tickers?: string[]; limit?: number } = {},
): Promise<Record<string, unknown>> {
  const tickers: string[] = [];
  for (const raw of input.tickers ?? []) {
    const symbol = parseSymbol(raw);
    if (typeof symbol !== "string") return symbol;
    if (!tickers.includes(symbol)) tickers.push(symbol);
  }
  if (tickers.length > 8) return fail("too_many_tickers");
  const limit = input.limit == null ? 8 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 15) {
    return fail("invalid_limit", { message: "News lookup limit must be an integer from 1 to 15." });
  }
  const params: Record<string, string> = { limit: String(limit) };
  if (tickers.length > 0) params.tickers = tickers.join(",");
  const loaded = await load(lookup, "news", params);
  if (isError(loaded)) return loaded;
  const body = loaded.body;
  const items = Array.isArray(body.items) ? body.items.slice(0, limit) : [];
  return {
    ok: true,
    tickers: Array.isArray(body.tickers) ? body.tickers : tickers,
    items,
    fetched_at: body.fetched_at ?? null,
    cached: body.cached ?? false,
    stale: body.stale ?? false,
    ...(body.stale === true && body.stale_reason != null ? { stale_reason: body.stale_reason } : {}),
    ...(envelopeNote(body) ? { note: envelopeNote(body) } : {}),
  };
}

/** Build the same query URL the Alpha Vantage HTTP routes already parse. */
export function avChatUrl(kind: AvChatKind, params: Record<string, string> = {}): URL {
  const url = new URL(`https://dashboard.internal/alphavantage/${kind}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url;
}
