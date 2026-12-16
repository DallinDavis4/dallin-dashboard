/** Alpha Vantage functions this app calls. The free tier is 25 requests per UTC day and 1 per second. */
export const AV_FUNCTIONS = [
  "GLOBAL_QUOTE",
  "OVERVIEW",
  "EARNINGS",
  "EARNINGS_CALENDAR",
  "NEWS_SENTIMENT",
  "TOP_GAINERS_LOSERS",
  "TIME_SERIES_DAILY",
] as const;

export type AvFn = (typeof AV_FUNCTIONS)[number];

export const AV_DAILY_LIMIT = 25;
export const AV_MIN_GAP_MS = 1000;
/** How long to wait before calling again after Alpha Vantage refuses, or after an upstream miss. */
export const AV_BACKOFF_MS = 60_000;

/** Quotes 15 min, movers 30 min, news 60 min, daily bars 4 h, fundamentals and calendars 24 h. */
export const AV_TTL_MS: Record<AvFn, number> = {
  GLOBAL_QUOTE: 15 * 60_000,
  TOP_GAINERS_LOSERS: 30 * 60_000,
  NEWS_SENTIMENT: 60 * 60_000,
  TIME_SERIES_DAILY: 4 * 60 * 60_000,
  OVERVIEW: 24 * 60 * 60_000,
  EARNINGS: 24 * 60 * 60_000,
  EARNINGS_CALENDAR: 24 * 60 * 60_000,
};

export const AV_TTL_SECONDS: Record<string, number> = {
  quote: AV_TTL_MS.GLOBAL_QUOTE / 1000,
  movers: AV_TTL_MS.TOP_GAINERS_LOSERS / 1000,
  news: AV_TTL_MS.NEWS_SENTIMENT / 1000,
  daily: AV_TTL_MS.TIME_SERIES_DAILY / 1000,
  overview: AV_TTL_MS.OVERVIEW / 1000,
  earnings: AV_TTL_MS.EARNINGS / 1000,
  earnings_calendar: AV_TTL_MS.EARNINGS_CALENDAR / 1000,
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
