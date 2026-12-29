/** Query parsing for read-only Robby Alpaca Market Data proxy routes. */

import type { OptionsFeed, OptionsQuery, ParsedQuery } from "./alpaca-market-query";
import { parseOptionsQuery } from "./alpaca-market-query";

const UNDERLYING = /^[A-Z]{1,6}(\.[A-Z])?$/;
const OCC = /^[A-Z]{1,6}\d{6}[CP]\d{8}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const STOCK_FEEDS = new Set(["iex", "sip", "delayed_sip"]);
const OPTION_FEEDS = new Set(["indicative", "opra"]);
const TIMEFRAMES = new Set(["1Min", "5Min", "15Min", "1Hour", "1Day"]);
const ADJUSTMENTS = new Set(["raw", "split", "dividend", "spin-off", "all"]);
const SORTS = new Set(["asc", "desc"]);
const CORPORATE_TYPES = new Set([
  "reverse_split",
  "forward_split",
  "unit_split",
  "cash_dividend",
  "stock_dividend",
  "spin_off",
  "cash_merger",
  "stock_merger",
  "stock_and_cash_merger",
  "redemption",
  "name_change",
  "worthless_removal",
  "rights_distribution",
  "partial_call",
  "reorganization",
  "capital_gains_distribution",
]);
const DATA_QUALITY = new Set(["complete", "all"]);
const MAX_STOCK_SYMBOLS = 100;
const MAX_OPTION_SYMBOLS = 100;
const MAX_PAGE_TOKEN = 4096;

export type StockFeed = "iex" | "sip" | "delayed_sip";
export type BarTimeframe = "1Min" | "5Min" | "15Min" | "1Hour" | "1Day";
export type BarAdjustment = "raw" | "split" | "dividend" | "spin-off" | "all";
export type SortOrder = "asc" | "desc";
export type CorporateDataQuality = "complete" | "all";

export interface StockBarsQuery {
  symbols: string[];
  timeframe: BarTimeframe;
  start?: string;
  end?: string;
  limit: number;
  adjustment: string;
  feed: StockFeed;
  page_token?: string;
  sort?: SortOrder;
  asof?: string;
}

export interface StockLatestQuery {
  symbols: string[];
  feed: StockFeed;
}

export interface OptionBarsQuery {
  symbols: string[];
  timeframe: BarTimeframe;
  start?: string;
  end?: string;
  limit: number;
  page_token?: string;
  sort?: SortOrder;
}

export interface OptionQuotesQuery {
  symbols: string[];
  feed: OptionsFeed;
}

export interface CorporateActionsQuery {
  symbols?: string[];
  types?: string[];
  start?: string;
  end?: string;
  limit: number;
  page_token?: string;
  sort?: SortOrder;
  data_quality?: CorporateDataQuality;
}

export interface CalendarQuery {
  start?: string;
  end?: string;
}

function optional(params: URLSearchParams, name: string): string | null {
  const raw = params.get(name);
  if (raw == null) return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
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

function parseInstant(name: string, raw: string | null): ParsedQuery<string | undefined> {
  if (raw == null) return { ok: true, value: undefined };
  if (DATE.test(raw)) return parseDate(name, raw);
  if (!INSTANT.test(raw) || !Number.isFinite(Date.parse(raw))) {
    return { ok: false, error: `${name} must be YYYY-MM-DD or RFC-3339` };
  }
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
  if (!allowed.has(value)) return { ok: false, error: `${name} must be ${[...allowed].join(", ")}` };
  return { ok: true, value: value as T };
}

function parseOptionalEnum<T extends string>(name: string, raw: string | null, allowed: Set<string>): ParsedQuery<T | undefined> {
  if (raw == null) return { ok: true, value: undefined };
  const parsed = parseEnum<T>(name, raw, allowed, [...allowed][0] as T);
  if (!parsed.ok) return parsed;
  return { ok: true, value: parsed.value };
}

function parsePageToken(raw: string | null): ParsedQuery<string | undefined> {
  if (raw == null) return { ok: true, value: undefined };
  if (raw.length > MAX_PAGE_TOKEN) return { ok: false, error: "page_token is too long" };
  return { ok: true, value: raw };
}

function parseSymbolList(
  raw: string | null,
  kind: "stock" | "option",
  max: number,
): ParsedQuery<string[]> {
  if (raw == null || raw.trim() === "") return { ok: false, error: "symbols is required" };
  const parts = raw.split(",").map((part) => part.trim().toUpperCase()).filter(Boolean);
  if (parts.length === 0) return { ok: false, error: "symbols is required" };
  if (parts.length > max) return { ok: false, error: `symbols accepts at most ${max} tickers` };
  const seen = new Set<string>();
  const symbols: string[] = [];
  for (const symbol of parts) {
    const ok = kind === "stock" ? UNDERLYING.test(symbol) : OCC.test(symbol);
    if (!ok) {
      return {
        ok: false,
        error: kind === "stock" ? "symbols must be tickers like AAPL or BRK.B" : "symbols must be OCC contract symbols like AAPL270116C00200000",
      };
    }
    if (seen.has(symbol)) continue;
    seen.add(symbol);
    symbols.push(symbol);
  }
  return { ok: true, value: symbols };
}

function parseTimeframe(raw: string | null): ParsedQuery<BarTimeframe> {
  if (raw == null) return { ok: false, error: "timeframe is required" };
  const value = raw.trim();
  if (!TIMEFRAMES.has(value)) return { ok: false, error: "timeframe must be 1Min, 5Min, 15Min, 1Hour, or 1Day" };
  return { ok: true, value: value as BarTimeframe };
}

function parseAdjustment(raw: string | null): ParsedQuery<string> {
  if (raw == null) return { ok: true, value: "raw" };
  const parts = raw.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) return { ok: false, error: "adjustment must be raw, split, dividend, spin-off, or all" };
  const seen = new Set<string>();
  for (const part of parts) {
    if (!ADJUSTMENTS.has(part)) return { ok: false, error: "adjustment must be raw, split, dividend, spin-off, or all" };
    if (seen.has(part)) return { ok: false, error: "adjustment values must be unique" };
    seen.add(part);
  }
  if (seen.has("all") && seen.size > 1) return { ok: false, error: "adjustment all cannot be combined with other values" };
  if (seen.has("raw") && seen.size > 1) return { ok: false, error: "adjustment raw cannot be combined with other values" };
  return { ok: true, value: parts.join(",") };
}

function parseTypes(raw: string | null): ParsedQuery<string[] | undefined> {
  if (raw == null) return { ok: true, value: undefined };
  const parts = raw.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) return { ok: false, error: "types must be a comma-separated list of corporate action types" };
  for (const part of parts) {
    if (!CORPORATE_TYPES.has(part)) return { ok: false, error: `types contains an unknown corporate action: ${part}` };
  }
  return { ok: true, value: parts };
}

function symbolsParam(params: URLSearchParams): string | null {
  return optional(params, "symbols") ?? optional(params, "symbol");
}

/** Historical stock bars. One Alpaca page; the client follows next_page_token. */
export function parseStockBarsQuery(url: URL): ParsedQuery<StockBarsQuery> {
  const params = url.searchParams;
  const symbols = parseSymbolList(symbolsParam(params), "stock", MAX_STOCK_SYMBOLS);
  if (!symbols.ok) return symbols;
  const timeframe = parseTimeframe(optional(params, "timeframe"));
  if (!timeframe.ok) return timeframe;
  const start = parseInstant("start", optional(params, "start"));
  if (!start.ok) return start;
  const end = parseInstant("end", optional(params, "end"));
  if (!end.ok) return end;
  const limit = parseCappedInt("limit", optional(params, "limit"), 1000, 10_000);
  if (!limit.ok) return limit;
  const adjustment = parseAdjustment(optional(params, "adjustment"));
  if (!adjustment.ok) return adjustment;
  const feed = parseEnum<StockFeed>("feed", optional(params, "feed"), STOCK_FEEDS, "iex");
  if (!feed.ok) return feed;
  const page_token = parsePageToken(optional(params, "page_token"));
  if (!page_token.ok) return page_token;
  const sort = parseOptionalEnum<SortOrder>("sort", optional(params, "sort"), SORTS);
  if (!sort.ok) return sort;
  const asof = parseDate("asof", optional(params, "asof"));
  if (!asof.ok) return asof;
  return {
    ok: true,
    value: {
      symbols: symbols.value,
      timeframe: timeframe.value,
      start: start.value,
      end: end.value,
      limit: limit.value,
      adjustment: adjustment.value,
      feed: feed.value,
      page_token: page_token.value,
      sort: sort.value,
      asof: asof.value,
    },
  };
}

/** Latest stock quotes, trades, or snapshots for a symbol list. */
export function parseStockLatestQuery(url: URL): ParsedQuery<StockLatestQuery> {
  const params = url.searchParams;
  const symbols = parseSymbolList(symbolsParam(params), "stock", MAX_STOCK_SYMBOLS);
  if (!symbols.ok) return symbols;
  const feed = parseEnum<StockFeed>("feed", optional(params, "feed"), STOCK_FEEDS, "iex");
  if (!feed.ok) return feed;
  return { ok: true, value: { symbols: symbols.value, feed: feed.value } };
}

/** Historical option bars for OCC contract symbols. */
export function parseOptionBarsQuery(url: URL): ParsedQuery<OptionBarsQuery> {
  const params = url.searchParams;
  const symbols = parseSymbolList(symbolsParam(params), "option", MAX_OPTION_SYMBOLS);
  if (!symbols.ok) return symbols;
  const timeframe = parseTimeframe(optional(params, "timeframe"));
  if (!timeframe.ok) return timeframe;
  const start = parseInstant("start", optional(params, "start"));
  if (!start.ok) return start;
  const end = parseInstant("end", optional(params, "end"));
  if (!end.ok) return end;
  const limit = parseCappedInt("limit", optional(params, "limit"), 1000, 10_000);
  if (!limit.ok) return limit;
  const page_token = parsePageToken(optional(params, "page_token"));
  if (!page_token.ok) return page_token;
  const sort = parseOptionalEnum<SortOrder>("sort", optional(params, "sort"), SORTS);
  if (!sort.ok) return sort;
  return {
    ok: true,
    value: {
      symbols: symbols.value,
      timeframe: timeframe.value,
      start: start.value,
      end: end.value,
      limit: limit.value,
      page_token: page_token.value,
      sort: sort.value,
    },
  };
}

/** Latest option quotes for OCC contract symbols. Default feed is indicative. */
export function parseOptionQuotesQuery(url: URL): ParsedQuery<OptionQuotesQuery> {
  const params = url.searchParams;
  const symbols = parseSymbolList(symbolsParam(params), "option", MAX_OPTION_SYMBOLS);
  if (!symbols.ok) return symbols;
  const feed = parseEnum<OptionsFeed>("feed", optional(params, "feed"), OPTION_FEEDS, "indicative");
  if (!feed.ok) return feed;
  return { ok: true, value: { symbols: symbols.value, feed: feed.value } };
}

/** Raw option-chain snapshots. Reuses the existing chain filters. */
export function parseOptionSnapshotsQuery(url: URL): ParsedQuery<OptionsQuery> {
  return parseOptionsQuery(url);
}

export function parseCorporateActionsQuery(url: URL): ParsedQuery<CorporateActionsQuery> {
  const params = url.searchParams;
  const symbolsRaw = symbolsParam(params);
  let symbols: string[] | undefined;
  if (symbolsRaw != null) {
    const parsed = parseSymbolList(symbolsRaw, "stock", MAX_STOCK_SYMBOLS);
    if (!parsed.ok) return parsed;
    symbols = parsed.value;
  }
  const types = parseTypes(optional(params, "types"));
  if (!types.ok) return types;
  const start = parseDate("start", optional(params, "start"));
  if (!start.ok) return start;
  const end = parseDate("end", optional(params, "end"));
  if (!end.ok) return end;
  const limit = parseCappedInt("limit", optional(params, "limit"), 100, 1000);
  if (!limit.ok) return limit;
  const page_token = parsePageToken(optional(params, "page_token"));
  if (!page_token.ok) return page_token;
  const sort = parseOptionalEnum<SortOrder>("sort", optional(params, "sort"), SORTS);
  if (!sort.ok) return sort;
  const data_quality = parseOptionalEnum<CorporateDataQuality>("data_quality", optional(params, "data_quality"), DATA_QUALITY);
  if (!data_quality.ok) return data_quality;
  return {
    ok: true,
    value: {
      symbols,
      types: types.value,
      start: start.value,
      end: end.value,
      limit: limit.value,
      page_token: page_token.value,
      sort: sort.value,
      data_quality: data_quality.value,
    },
  };
}

export function parseCalendarQuery(url: URL): ParsedQuery<CalendarQuery> {
  const params = url.searchParams;
  const start = parseDate("start", optional(params, "start"));
  if (!start.ok) return start;
  const end = parseDate("end", optional(params, "end"));
  if (!end.ok) return end;
  return { ok: true, value: { start: start.value, end: end.value } };
}

function setIf(params: URLSearchParams, name: string, value: string | number | undefined): void {
  if (value === undefined) return;
  params.set(name, String(value));
}

export function stockBarsSearch(query: StockBarsQuery): string {
  const params = new URLSearchParams();
  params.set("symbols", query.symbols.join(","));
  params.set("timeframe", query.timeframe);
  params.set("limit", String(query.limit));
  params.set("adjustment", query.adjustment);
  params.set("feed", query.feed);
  setIf(params, "start", query.start);
  setIf(params, "end", query.end);
  setIf(params, "page_token", query.page_token);
  setIf(params, "sort", query.sort);
  setIf(params, "asof", query.asof);
  return params.toString();
}

export function stockLatestSearch(query: StockLatestQuery): string {
  const params = new URLSearchParams();
  params.set("symbols", query.symbols.join(","));
  params.set("feed", query.feed);
  return params.toString();
}

export function optionBarsSearch(query: OptionBarsQuery): string {
  const params = new URLSearchParams();
  params.set("symbols", query.symbols.join(","));
  params.set("timeframe", query.timeframe);
  params.set("limit", String(query.limit));
  setIf(params, "start", query.start);
  setIf(params, "end", query.end);
  setIf(params, "page_token", query.page_token);
  setIf(params, "sort", query.sort);
  return params.toString();
}

export function optionQuotesSearch(query: OptionQuotesQuery): string {
  const params = new URLSearchParams();
  params.set("symbols", query.symbols.join(","));
  params.set("feed", query.feed);
  return params.toString();
}

export function corporateActionsSearch(query: CorporateActionsQuery): string {
  const params = new URLSearchParams();
  params.set("limit", String(query.limit));
  if (query.symbols?.length) params.set("symbols", query.symbols.join(","));
  if (query.types?.length) params.set("types", query.types.join(","));
  setIf(params, "start", query.start);
  setIf(params, "end", query.end);
  setIf(params, "page_token", query.page_token);
  setIf(params, "sort", query.sort);
  setIf(params, "data_quality", query.data_quality);
  return params.toString();
}

export function calendarSearch(query: CalendarQuery): string {
  const params = new URLSearchParams();
  setIf(params, "start", query.start);
  setIf(params, "end", query.end);
  return params.toString();
}

export type { OptionsQuery };
