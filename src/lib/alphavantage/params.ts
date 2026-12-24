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

const INDICATORS = new Set(["RSI", "SMA", "EMA", "BBANDS", "ATR"]);
const MACRO = new Set(["TREASURY_YIELD", "FEDERAL_FUNDS_RATE", "CPI", "UNEMPLOYMENT", "REAL_GDP"]);
const MATURITIES = new Set(["3month", "2year", "5year", "7year", "10year", "30year"]);

function readPeriod(url: URL, fallback: string): string {
  const raw = (url.searchParams.get("time_period") ?? fallback).trim();
  if (!/^\d{1,3}$/.test(raw)) throw new AvInput("invalid_time_period");
  const period = Number(raw);
  if (period < 2 || period > 200) throw new AvInput("invalid_time_period");
  return String(period);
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
    case "indicator": {
      const indicator = (url.searchParams.get("indicator") ?? "RSI").trim().toUpperCase();
      if (!INDICATORS.has(indicator)) throw new AvInput("invalid_indicator");
      const interval = (url.searchParams.get("interval") ?? "daily").trim().toLowerCase();
      if (interval !== "daily" && interval !== "weekly") throw new AvInput("invalid_interval");
      const fallback = indicator === "RSI" || indicator === "ATR" ? "14" : "20";
      const params: Record<string, string> = {
        symbol: readSymbol(url),
        interval,
        time_period: readPeriod(url, fallback),
      };
      if (indicator !== "ATR") params.series_type = "close";
      return { fn: indicator as AvQuery["fn"], params };
    }
    case "insider": {
      const mode = (url.searchParams.get("mode") ?? "insider").trim().toLowerCase();
      const symbol = readSymbol(url);
      if (mode === "institutional") return { fn: "INSTITUTIONAL_HOLDINGS", params: { symbol } };
      if (mode === "congress") return { fn: "CONGRESS_TRADES", params: { symbol } };
      if (mode !== "insider") throw new AvInput("invalid_mode");
      return { fn: "INSIDER_TRANSACTIONS", params: { symbol } };
    }
    case "earnings-intel": {
      const mode = (url.searchParams.get("mode") ?? "history").trim().toLowerCase();
      if (mode === "history") return { fn: "EARNINGS", params: { symbol: readSymbol(url) } };
      if (mode === "estimates") return { fn: "EARNINGS_ESTIMATES", params: { symbol: readSymbol(url) } };
      if (mode === "calendar") {
        const horizon = (url.searchParams.get("horizon") ?? "3month").trim().toLowerCase();
        if (horizon !== "3month" && horizon !== "6month" && horizon !== "12month") throw new AvInput("invalid_horizon");
        return { fn: "EARNINGS_CALENDAR", params: { horizon, symbol: readSymbol(url) } };
      }
      if (mode === "transcript") {
        const quarter = (url.searchParams.get("quarter") ?? "").trim().toUpperCase();
        if (!/^\d{4}Q[1-4]$/.test(quarter)) throw new AvInput("invalid_quarter");
        return { fn: "EARNINGS_CALL_TRANSCRIPT", params: { symbol: readSymbol(url), quarter } };
      }
      throw new AvInput("invalid_mode");
    }
    case "macro": {
      const indicator = (url.searchParams.get("indicator") ?? "TREASURY_YIELD").trim().toUpperCase();
      if (!MACRO.has(indicator)) throw new AvInput("invalid_indicator");
      if (indicator === "TREASURY_YIELD") {
        const maturity = (url.searchParams.get("maturity") ?? "10year").trim().toLowerCase();
        if (!MATURITIES.has(maturity)) throw new AvInput("invalid_maturity");
        return { fn: "TREASURY_YIELD", params: { interval: "monthly", maturity } };
      }
      if (indicator === "FEDERAL_FUNDS_RATE" || indicator === "CPI") {
        return { fn: indicator as AvQuery["fn"], params: { interval: "monthly" } };
      }
      if (indicator === "REAL_GDP") return { fn: "REAL_GDP", params: { interval: "quarterly" } };
      return { fn: "UNEMPLOYMENT", params: {} };
    }
    case "options": {
      const metric = (url.searchParams.get("metric") ?? "put_call").trim().toLowerCase();
      const symbol = readSymbol(url);
      if (metric === "put_call") return { fn: "REALTIME_PUT_CALL_RATIO", params: { symbol } };
      if (metric === "volume_oi" || metric === "volume_to_open_interest") {
        return { fn: "REALTIME_VOLUME_OPEN_INTEREST_RATIO", params: { symbol } };
      }
      throw new AvInput("invalid_metric");
    }
    default:
      throw new AvInput("not_found");
  }
}
