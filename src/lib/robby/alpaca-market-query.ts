/** Query parsing for the read-only Robby Alpaca market-data routes. */

const UNDERLYING = /^[A-Z]{1,6}(\.[A-Z])?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FEEDS = new Set(["indicative", "opra"]);
const OPTION_TYPES = new Set(["call", "put"]);
const SCREENER_TYPES = new Set(["both", "most-actives", "movers"]);
const MOST_ACTIVES_BY = new Set(["volume", "trades"]);
const MARKET_TYPES = new Set(["stocks", "crypto"]);

export type OptionsFeed = "indicative" | "opra";
export type OptionType = "call" | "put";
export type ScreenerType = "both" | "most-actives" | "movers";
export type MostActivesBy = "volume" | "trades";
export type MarketType = "stocks" | "crypto";

export type ParsedQuery<T> = { ok: true; value: T } | { ok: false; error: string };

export interface OptionsQuery {
  symbol: string;
  feed: OptionsFeed;
  type?: OptionType;
  expiration_date?: string;
  expiration_date_gte?: string;
  expiration_date_lte?: string;
  strike_price_gte?: string;
  strike_price_lte?: string;
  limit: number;
  page_token?: string;
}

export interface ScreenerQuery {
  type: ScreenerType;
  by: MostActivesBy;
  market_type: MarketType;
  top: number;
}

function optional(params: URLSearchParams, name: string): string | null {
  const raw = params.get(name);
  if (raw == null) return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

function parseUnderlying(raw: string | null): ParsedQuery<string> {
  if (raw == null || raw.trim() === "") return { ok: false, error: "symbol is required" };
  const symbol = raw.trim().toUpperCase();
  if (!UNDERLYING.test(symbol)) return { ok: false, error: "symbol must be an underlying ticker like NVDA" };
  return { ok: true, value: symbol };
}

function parseDate(name: string, raw: string | null): ParsedQuery<string | undefined> {
  if (raw == null) return { ok: true, value: undefined };
  if (!DATE.test(raw)) return { ok: false, error: `${name} must be YYYY-MM-DD` };
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return { ok: false, error: `${name} must be YYYY-MM-DD` };
  }
  return { ok: true, value: raw };
}

function parseStrike(name: string, raw: string | null): ParsedQuery<string | undefined> {
  if (raw == null) return { ok: true, value: undefined };
  if (!/^\d+(\.\d+)?$/.test(raw)) return { ok: false, error: `${name} must be a number` };
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return { ok: false, error: `${name} must be a number` };
  return { ok: true, value: raw };
}

function parseCappedInt(name: string, raw: string | null, fallback: number, cap: number): ParsedQuery<number> {
  if (raw == null) return { ok: true, value: fallback };
  if (!/^\d+$/.test(raw)) return { ok: false, error: `${name} must be an integer` };
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) return { ok: false, error: `${name} must be an integer` };
  return { ok: true, value: Math.min(value, cap) };
}

function parseEnum<T extends string>(name: string, raw: string | null, allowed: Set<string>, fallback: T): ParsedQuery<T> {
  if (raw == null) return { ok: true, value: fallback };
  const value = raw.trim().toLowerCase();
  if (!allowed.has(value)) return { ok: false, error: `${name} must be ${[...allowed].join(" or ")}` };
  return { ok: true, value: value as T };
}

/** Required `symbol` plus optional option-chain filters forwarded to Alpaca. */
export function parseOptionsQuery(url: URL): ParsedQuery<OptionsQuery> {
  const params = url.searchParams;
  const symbol = parseUnderlying(params.get("symbol"));
  if (!symbol.ok) return symbol;

  const feed = parseEnum<OptionsFeed>("feed", optional(params, "feed"), FEEDS, "indicative");
  if (!feed.ok) return feed;

  const typeRaw = optional(params, "type");
  let type: OptionType | undefined;
  if (typeRaw != null) {
    const parsedType = parseEnum<OptionType>("type", typeRaw, OPTION_TYPES, "call");
    if (!parsedType.ok) return parsedType;
    type = parsedType.value;
  }

  const expiration_date = parseDate("expiration_date", optional(params, "expiration_date"));
  if (!expiration_date.ok) return expiration_date;
  const expiration_date_gte = parseDate("expiration_date_gte", optional(params, "expiration_date_gte"));
  if (!expiration_date_gte.ok) return expiration_date_gte;
  const expiration_date_lte = parseDate("expiration_date_lte", optional(params, "expiration_date_lte"));
  if (!expiration_date_lte.ok) return expiration_date_lte;

  const strike_price_gte = parseStrike("strike_price_gte", optional(params, "strike_price_gte"));
  if (!strike_price_gte.ok) return strike_price_gte;
  const strike_price_lte = parseStrike("strike_price_lte", optional(params, "strike_price_lte"));
  if (!strike_price_lte.ok) return strike_price_lte;

  const limit = parseCappedInt("limit", optional(params, "limit"), 100, 1000);
  if (!limit.ok) return limit;

  const pageTokenRaw = optional(params, "page_token");
  if (pageTokenRaw != null && pageTokenRaw.length > 2048) return { ok: false, error: "page_token is too long" };

  return {
    ok: true,
    value: {
      symbol: symbol.value,
      feed: feed.value,
      type,
      expiration_date: expiration_date.value,
      expiration_date_gte: expiration_date_gte.value,
      expiration_date_lte: expiration_date_lte.value,
      strike_price_gte: strike_price_gte.value,
      strike_price_lte: strike_price_lte.value,
      limit: limit.value,
      page_token: pageTokenRaw ?? undefined,
    },
  };
}

/** Screener filters. `top` is capped at 50 for movers and 100 for most-actives. */
export function parseScreenerQuery(url: URL): ParsedQuery<ScreenerQuery> {
  const params = url.searchParams;
  const type = parseEnum<ScreenerType>("type", optional(params, "type"), SCREENER_TYPES, "both");
  if (!type.ok) return type;
  const by = parseEnum<MostActivesBy>("by", optional(params, "by"), MOST_ACTIVES_BY, "volume");
  if (!by.ok) return by;
  const market_type = parseEnum<MarketType>("market_type", optional(params, "market_type"), MARKET_TYPES, "stocks");
  if (!market_type.ok) return market_type;

  const topCap = type.value === "movers" ? 50 : 100;
  const top = parseCappedInt("top", optional(params, "top"), 20, topCap);
  if (!top.ok) return top;

  return { ok: true, value: { type: type.value, by: by.value, market_type: market_type.value, top: top.value } };
}

export function optionsSearch(query: OptionsQuery): string {
  const params = new URLSearchParams();
  params.set("feed", query.feed);
  params.set("limit", String(query.limit));
  if (query.type) params.set("type", query.type);
  if (query.expiration_date) params.set("expiration_date", query.expiration_date);
  if (query.expiration_date_gte) params.set("expiration_date_gte", query.expiration_date_gte);
  if (query.expiration_date_lte) params.set("expiration_date_lte", query.expiration_date_lte);
  if (query.strike_price_gte) params.set("strike_price_gte", query.strike_price_gte);
  if (query.strike_price_lte) params.set("strike_price_lte", query.strike_price_lte);
  if (query.page_token) params.set("page_token", query.page_token);
  return params.toString();
}

export function mostActivesTop(query: ScreenerQuery): number {
  return Math.min(query.top, 100);
}

export function moversTop(query: ScreenerQuery): number {
  return Math.min(query.top, 50);
}
