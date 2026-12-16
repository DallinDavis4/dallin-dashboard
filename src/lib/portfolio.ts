import { parseOcc } from "@/lib/robby/occ";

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
export function historyPoints(raw: { timestamp?: number[] | null; equity?: (number | null)[] | null }): Point[] {
  const ts = raw.timestamp ?? [];
  const eq = raw.equity ?? [];
  const out: Point[] = [];
  for (let i = 0; i < ts.length; i++) {
    const v = eq[i];
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    if (out.length === 0 && v === 0) continue;
    out.push({ t: new Date(ts[i] * 1000).toISOString(), v });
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
  /** The line under the name, e.g. "10 shares" or "1 contract · exp 1/16/27". */
  subtitle: string;
  /** Ticker whose price chart fits this holding (the underlying for an option). */
  chartSymbol: string;
};

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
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
      subtitle: `${count(p.qty, "contract", "contracts")}${short} · exp ${shortDate(occ.expiration)}`,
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
