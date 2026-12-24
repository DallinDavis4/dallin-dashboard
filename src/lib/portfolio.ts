import { parseOcc } from "@/lib/robby/occ";
import { formatExpiry } from "@/lib/robby/idea-display";
import { isCryptoTicker } from "@/lib/robby/instrument";
import { groupStrategies, type HeldPosition } from "@/lib/robby/defined-risk";

/** Chart ranges on the Trading page, shortest first. */
export const RANGES = ["1D", "1W", "1M", "3M", "1Y", "ALL"] as const;
export type Range = (typeof RANGES)[number];

export const RANGE_WORDS: Record<Range, string> = {
  "1D": "Today",
  "1W": "Past week",
  "1M": "Past month",
  "3M": "Past 3 months",
  "1Y": "Past year",
  ALL: "All time",
};

/** Alpaca account portfolio history query for each range (read only). */
export const HISTORY_QUERY: Record<Range, { period: string; timeframe: string }> = {
  "1D": { period: "1D", timeframe: "5Min" },
  "1W": { period: "1W", timeframe: "1H" },
  "1M": { period: "1M", timeframe: "1D" },
  "3M": { period: "3M", timeframe: "1D" },
  "1Y": { period: "1A", timeframe: "1D" },
  ALL: { period: "5A", timeframe: "1D" },
};

/** Stock bar query for each range: bar size and how far back to start. */
export const BARS_QUERY: Record<Range, { timeframe: string; days: number }> = {
  "1D": { timeframe: "5Min", days: 5 },
  "1W": { timeframe: "1Hour", days: 7 },
  "1M": { timeframe: "1Hour", days: 31 },
  "3M": { timeframe: "1Day", days: 92 },
  "1Y": { timeframe: "1Day", days: 366 },
  ALL: { timeframe: "1Week", days: 365 * 5 },
};

export type Point = { t: string; v: number };

/**
 * Turns Alpaca's parallel arrays into points. Drops empty slots and the zero balance an account
 * shows before it was funded, so "All time" starts at the first real value.
 */
function historyEquity(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function historyPoints(raw: { timestamp?: number[] | null; equity?: (number | string | null)[] | null }): Point[] {
  const ts = raw.timestamp ?? [];
  const eq = raw.equity ?? [];
  const out: Point[] = [];
  for (let i = 0; i < ts.length; i++) {
    const v = historyEquity(eq[i]);
    if (v === null) continue;
    if (out.length === 0 && v === 0) continue;
    out.push({ t: new Date(ts[i]! * 1000).toISOString(), v });
  }
  return out;
}

/** Change from the start of a range (or a given base, like yesterday's close) to a value. */
export function changeFrom(base: number | null | undefined, value: number): { amount: number; pct: number } | null {
  if (base === null || base === undefined || !Number.isFinite(base) || base === 0) return null;
  const amount = value - base;
  return { amount, pct: amount / base };
}

export type Holding = {
  symbol: string;
  kind: "stock" | "option";
  /** What to show as the row's name, e.g. "AAPL" or "AAPL $200 Call". */
  title: string;
  /** The line under the name, e.g. "10 shares" or "1 contract · exp Jan 16, 2027". */
  subtitle: string;
  /** Ticker whose price chart fits this holding (the underlying for an option). */
  chartSymbol: string;
};

const strikeText = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const count = (n: number, one: string, many: string) => {
  const abs = Math.abs(n);
  const shown = Number.isInteger(abs) ? String(abs) : abs.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return `${shown} ${abs === 1 ? one : many}`;
};

/** Readable name for a position, parsing option contract symbols. */
export function describeHolding(p: { symbol: string; qty: number; side: string }): Holding {
  const occ = parseOcc(p.symbol);
  const short = p.side === "short" ? " short" : "";
  if (occ) {
    return {
      symbol: p.symbol,
      kind: "option",
      title: `${occ.underlying} ${strikeText(occ.strike)} ${occ.kind === "C" ? "Call" : "Put"}`,
      subtitle: `${count(p.qty, "contract", "contracts")}${short} · exp ${formatExpiry(occ.expiration)}`,
      chartSymbol: occ.underlying,
    };
  }
  return { symbol: p.symbol, kind: "stock", title: p.symbol, subtitle: `${count(p.qty, "share", "shares")}${short}`, chartSymbol: p.symbol };
}

/** What the coloured pill on each position row shows; tapping the list header cycles it. */
export const PILL_MODES = ["price", "today", "total", "equity"] as const;
export type PillMode = (typeof PILL_MODES)[number];
export const PILL_WORDS: Record<PillMode, string> = {
  price: "Last price",
  today: "Today's return",
  total: "Total return",
  equity: "Your equity",
};
export const nextPill = (m: PillMode): PillMode => PILL_MODES[(PILL_MODES.indexOf(m) + 1) % PILL_MODES.length];

/**
 * Stocks, option value, and cash for the allocation ring.
 * Grouped multi-leg spreads contribute their net market value, not the sum of each leg's absolute value.
 */
export function allocationMix(positions: HeldPosition[], cash: number): { stocks: number; spreads: number; cash: number } {
  const strategies = groupStrategies(positions);
  const claimed = new Set(strategies.flatMap((group) => group.legs.map((leg) => leg.symbol.toUpperCase())));
  let stocks = 0;
  let spreads = 0;
  for (const group of strategies) spreads += Math.abs(group.market_value_usd);
  const leftoverOptions = new Map<string, number>();
  for (const position of positions) {
    if (claimed.has(position.symbol.toUpperCase())) continue;
    const occ = parseOcc(position.symbol);
    if (occ) {
      const key = `${occ.underlying}:${occ.expiration}`;
      leftoverOptions.set(key, (leftoverOptions.get(key) ?? 0) + position.market_value);
    } else {
      stocks += Math.max(0, position.market_value);
    }
  }
  // Live Alpaca shorts arrive with a negative market_value. Net the remaining legs, then take the absolute spread value.
  for (const net of leftoverOptions.values()) spreads += Math.abs(net);
  return { stocks, spreads, cash: Math.max(0, cash) };
}

/** Where a spread sits between max loss (0) and max profit (1). Unlimited profit uses twice max loss as the far end. */
export function spreadProgress(pl: number, maxLoss: number | null, maxProfit: number | null): number {
  const floor = -(maxLoss ?? Math.max(Math.abs(pl), 1));
  const ceiling = maxProfit ?? Math.max(maxLoss ?? Math.abs(pl), 1);
  const span = ceiling - floor;
  if (span <= 0) return 0.5;
  return Math.min(1, Math.max(0, (pl - floor) / span));
}

/** Map a position's total return onto a 0-1 meter centered at breakeven. */
export function positionProgress(plpc: number): number {
  return Math.min(1, Math.max(0, 0.5 + plpc / 0.4));
}

/**
 * Drop history from before the latest funding reset. A reset is a one-step jump of at least
 * $250 and 35%, such as a paper book moving from $2,000 to $1,000.
 */
export function afterLastReset(points: Point[], equity?: number): Point[] {
  if (points.length < 2) return points;
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]?.v ?? 0;
    const cur = points[i]?.v ?? 0;
    if (prev <= 0) continue;
    const jump = Math.abs(cur - prev);
    if (jump >= 250 && jump / prev >= 0.35) start = i;
  }
  // Live Alpaca history can step down from a prior funding level across several bars, so also
  // rebase when the series opens far from the current account equity.
  if (equity && equity > 0) {
    const opened = points[start]?.v ?? 0;
    if (opened > 0 && Math.abs(opened - equity) / equity > 0.45) {
      const entered = points.findIndex((point, index) => index >= start && Math.abs(point.v - equity) / equity <= 0.35);
      if (entered > start) start = entered;
    }
  }
  return points.slice(start);
}

/** Week P/L from the first post-reset point of a 1W history series to the live equity. */
export function weekChange(points: Point[] | null, equity: number): { amount: number; pct: number } | null {
  const funded = afterLastReset(points ?? [], equity);
  return changeFrom(funded[0]?.v ?? null, equity);
}

/** Position list tabs, in the order shown on Trading. */
export const POSITION_TABS = ["stocks", "options", "etfs", "crypto"] as const;
export type PositionTab = (typeof POSITION_TABS)[number];
export const POSITION_TAB_LABEL: Record<PositionTab, string> = {
  stocks: "Stocks",
  options: "Options",
  etfs: "ETFs",
  crypto: "Crypto",
};

const KNOWN_ETFS = new Set([
  "VOO",
  "SCHD",
  "QQQM",
  "QQQ",
  "SPY",
  "RSP",
  "VYM",
  "VXUS",
  "SGOV",
  "BND",
  "IWM",
  "TQQQ",
  "DIA",
  "VTI",
  "IVV",
  "XLK",
  "XLF",
  "XLE",
  "XLV",
  "XLI",
  "ARKK",
  "TLT",
  "GLD",
  "SLV",
  "HYG",
  "LQD",
  "JEPI",
  "JEPQ",
  "VIG",
  "VB",
  "VO",
  "VEA",
  "VWO",
]);

const FUND_CLASSES = new Set(["etf", "us_etf", "stock_fund", "dividend_fund", "bond"]);

export type PositionKindInput = {
  symbol: string;
  asset_class?: string | null;
  name?: string | null;
};

function cryptoSymbol(symbol: string): boolean {
  const value = symbol.trim().toUpperCase();
  if (value.includes("/USD") || value.endsWith("/USD")) return true;
  if (/^(BTC|ETH|SOL)USD$/.test(value)) return true;
  return isCryptoTicker(value);
}

function etfHint(value: string | null | undefined): boolean {
  const text = (value ?? "").toLowerCase();
  if (!text) return false;
  if (FUND_CLASSES.has(text) || text.includes("etf")) return true;
  return /\betfs?\b/.test(text) || text.includes("exchange traded") || text.includes("exchange-traded");
}

/** Classify one holding into Stocks, Options, ETFs, or Crypto. */
export function positionTab(input: PositionKindInput): PositionTab {
  const symbol = input.symbol.trim().toUpperCase();
  const klass = (input.asset_class ?? "").toLowerCase();
  if (parseOcc(symbol) || klass === "us_option" || klass === "option") return "options";
  if (klass === "crypto" || cryptoSymbol(symbol)) return "crypto";
  if (KNOWN_ETFS.has(symbol) || etfHint(input.asset_class) || etfHint(input.name)) return "etfs";
  return "stocks";
}

/** Prefer Stocks, otherwise the first tab that still has rows. */
export function defaultPositionTab(counts: Record<PositionTab, number>): PositionTab {
  if (counts.stocks > 0) return "stocks";
  return POSITION_TABS.find((tab) => counts[tab] > 0) ?? "stocks";
}
