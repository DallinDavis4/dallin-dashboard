/** Alpha Vantage functions this app calls. The free tier is 25 requests per UTC day and 1 per second. */
export const AV_FUNCTIONS = [
  "GLOBAL_QUOTE",
  "OVERVIEW",
  "EARNINGS",
  "EARNINGS_CALENDAR",
  "NEWS_SENTIMENT",
  "TOP_GAINERS_LOSERS",
  "TIME_SERIES_DAILY",
  "RSI",
  "SMA",
  "EMA",
  "BBANDS",
  "ATR",
  "INSIDER_TRANSACTIONS",
  "INSTITUTIONAL_HOLDINGS",
  "CONGRESS_TRADES",
  "EARNINGS_ESTIMATES",
  "EARNINGS_CALL_TRANSCRIPT",
  "TREASURY_YIELD",
  "FEDERAL_FUNDS_RATE",
  "CPI",
  "UNEMPLOYMENT",
  "REAL_GDP",
  "REALTIME_PUT_CALL_RATIO",
  "REALTIME_VOLUME_OPEN_INTEREST_RATIO",
] as const;

export type AvFn = (typeof AV_FUNCTIONS)[number];

export const AV_DAILY_LIMIT = 25;
export const AV_MIN_GAP_MS = 1000;
/** How long to wait before calling again after Alpha Vantage refuses, or after an upstream miss. */
export const AV_BACKOFF_MS = 60_000;

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** Quotes 15 min, movers 30 min, news 60 min, daily bars and indicators 4 h, slower research 24 h. */
export const AV_TTL_MS: Record<AvFn, number> = {
  GLOBAL_QUOTE: 15 * 60_000,
  TOP_GAINERS_LOSERS: 30 * 60_000,
  NEWS_SENTIMENT: HOUR,
  TIME_SERIES_DAILY: 4 * HOUR,
  OVERVIEW: DAY,
  EARNINGS: DAY,
  EARNINGS_CALENDAR: DAY,
  RSI: 4 * HOUR,
  SMA: 4 * HOUR,
  EMA: 4 * HOUR,
  BBANDS: 4 * HOUR,
  ATR: 4 * HOUR,
  INSIDER_TRANSACTIONS: DAY,
  INSTITUTIONAL_HOLDINGS: DAY,
  CONGRESS_TRADES: DAY,
  EARNINGS_ESTIMATES: DAY,
  EARNINGS_CALL_TRANSCRIPT: DAY,
  TREASURY_YIELD: DAY,
  FEDERAL_FUNDS_RATE: DAY,
  CPI: DAY,
  UNEMPLOYMENT: DAY,
  REAL_GDP: DAY,
  REALTIME_PUT_CALL_RATIO: 30 * 60_000,
  REALTIME_VOLUME_OPEN_INTEREST_RATIO: 30 * 60_000,
};

export const AV_TTL_SECONDS: Record<string, number> = {
  quote: AV_TTL_MS.GLOBAL_QUOTE / 1000,
  movers: AV_TTL_MS.TOP_GAINERS_LOSERS / 1000,
  news: AV_TTL_MS.NEWS_SENTIMENT / 1000,
  daily: AV_TTL_MS.TIME_SERIES_DAILY / 1000,
  overview: AV_TTL_MS.OVERVIEW / 1000,
  earnings: AV_TTL_MS.EARNINGS / 1000,
  earnings_calendar: AV_TTL_MS.EARNINGS_CALENDAR / 1000,
  indicator: AV_TTL_MS.RSI / 1000,
  insider: AV_TTL_MS.INSIDER_TRANSACTIONS / 1000,
  estimates: AV_TTL_MS.EARNINGS_ESTIMATES / 1000,
  transcript: AV_TTL_MS.EARNINGS_CALL_TRANSCRIPT / 1000,
  macro: AV_TTL_MS.TREASURY_YIELD / 1000,
  options: AV_TTL_MS.REALTIME_PUT_CALL_RATIO / 1000,
};

export type StaleReason = "rate_limited" | "daily_limit" | "upstream" | "pace";

export class AvInput extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "AvInput";
  }
}

/** The cache table or reserve function is missing. Deploy does not apply the migration. */
export class AvUnavailable extends Error {
  constructor() {
    super("alpha_vantage_cache_unavailable");
    this.name = "AvUnavailable";
  }
}

export interface CacheRow {
  fn: AvFn;
  payload: Record<string, unknown>;
  fetchedAt: number;
  retryAfter: number | null;
  note: StaleReason | null;
}

export type Reserve =
  | { ok: true; used: number }
  | { ok: false; reason: "daily" | "pace" | "cooldown"; used: number; waitMs: number };

export interface AvStore {
  get(key: string): Promise<CacheRow | null>;
  put(row: {
    key: string;
    fn: AvFn;
    params: Record<string, string>;
    payload: Record<string, unknown>;
    fetchedAt: number;
    retryAfter: number | null;
    note: StaleReason | null;
  }): Promise<void>;
  markRetry(key: string, retryAfter: number, note: StaleReason): Promise<void>;
  reserve(now: number): Promise<Reserve>;
  cooldown(untilMs: number): Promise<void>;
  usage(now: number): Promise<{ day: string; used: number; cooldownUntil: string | null }>;
  stats(now: number): Promise<{ entries: number; fresh: number; stale: number }>;
}

export interface FetchResult {
  httpStatus: number;
  body: unknown;
  text?: string;
}

export type Norm =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; status: number };

export type LoadResult = {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
};
