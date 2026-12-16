import { AvInput, type AvFn } from "./types";

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,11}$/;

const TOPICS = new Set([
  "blockchain",
  "earnings",
  "ipo",
  "mergers_and_acquisitions",
  "financial_markets",
  "economy_fiscal",
  "economy_monetary",
  "economy_macro",
  "energy_transportation",
  "finance",
  "life_sciences",
  "manufacturing",
  "real_estate",
  "retail_wholesale",
  "technology",
]);

export function normalizeSymbol(raw: string): string {
  const symbol = raw.trim().toUpperCase();
  if (!SYMBOL.test(symbol)) throw new AvInput("invalid_symbol");
  return symbol;
}

export function readSymbol(url: URL): string {
  const raw = url.searchParams.get("symbol");
  if (raw == null || raw.trim() === "") throw new AvInput("symbol_required");
  return normalizeSymbol(raw);
}

function readOptionalSymbol(url: URL): string | null {
  const raw = url.searchParams.get("symbol");
  if (raw == null || raw.trim() === "") return null;
  return normalizeSymbol(raw);
}

function readLimit(url: URL): string {
  const raw = url.searchParams.get("limit");
  if (raw == null || raw.trim() === "") return "15";
  if (!/^\d{1,2}$/.test(raw.trim())) throw new AvInput("invalid_limit");
  const limit = Number(raw);
  if (limit < 1 || limit > 50) throw new AvInput("invalid_limit");
  return String(limit);
}

function readSymbols(url: URL, name: string, max: number): string[] {
  const raw = url.searchParams.get(name);
  if (raw == null || raw.trim() === "") return [];
  const symbols = [...new Set(raw.split(",").map((part) => part.trim()).filter(Boolean).map(normalizeSymbol))].sort();
  if (symbols.length > max) throw new AvInput("too_many_tickers");
  return symbols;
}

function readTopics(url: URL): string[] {
  const raw = url.searchParams.get("topics");
  if (raw == null || raw.trim() === "") return [];
  const topics = [...new Set(raw.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean))].sort();
  if (topics.length > 3) throw new AvInput("too_many_topics");
  for (const topic of topics) {
    if (!TOPICS.has(topic)) throw new AvInput("invalid_topic");
  }
  return topics;
}

export interface AvQuery {
  fn: AvFn;
  params: Record<string, string>;
}

export function queryFor(kind: string, url: URL): AvQuery {
  switch (kind) {
    case "quote":
      return { fn: "GLOBAL_QUOTE", params: { symbol: readSymbol(url) } };
    case "overview":
      return { fn: "OVERVIEW", params: { symbol: readSymbol(url) } };
    case "earnings":
      return { fn: "EARNINGS", params: { symbol: readSymbol(url) } };
    case "earnings-calendar": {
      const horizon = (url.searchParams.get("horizon") ?? "3month").trim().toLowerCase();
      if (horizon !== "3month" && horizon !== "6month" && horizon !== "12month") throw new AvInput("invalid_horizon");
      const symbol = readOptionalSymbol(url);
      const params: Record<string, string> = { horizon };
      if (symbol) params.symbol = symbol;
      return { fn: "EARNINGS_CALENDAR", params };
    }
    case "news": {
      const tickers = readSymbols(url, "tickers", 8);
      const topics = readTopics(url);
      const params: Record<string, string> = { limit: readLimit(url), sort: "LATEST" };
      if (tickers.length > 0) params.tickers = tickers.join(",");
      if (topics.length > 0) params.topics = topics.join(",");
      return { fn: "NEWS_SENTIMENT", params };
    }
    case "movers":
      return { fn: "TOP_GAINERS_LOSERS", params: {} };
    case "daily":
      return { fn: "TIME_SERIES_DAILY", params: { symbol: readSymbol(url), outputsize: "compact" } };
    default:
      throw new AvInput("not_found");
  }
}
