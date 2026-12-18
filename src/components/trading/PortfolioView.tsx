"use client";

import { ChevronDown, ChevronLeft, RefreshCw } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import {
  changeFrom,
  describeHolding,
  nextPill,
  PILL_WORDS,
  type PillMode,
  type Point,
  RANGE_WORDS,
  RANGES,
  type Range,
} from "@/lib/portfolio";
import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { type PositionRow, usd } from "@/lib/trading-client";
import { cn } from "@/lib/utils";

const UP = "#00A804";
const DOWN = "#D93A00";

export const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
export const pctText = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(2)}%`;
export const tone = (n: number) => (n > 0 ? "text-green" : n < 0 ? "text-red" : "text-ink-dim");

function whenText(iso: string, range: Range): string {
  const d = new Date(iso);
  if (range === "1D") return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (range === "1W" || range === "1M") return d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric" });
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

/** Loads a series of points from one of the read-only trading routes, refreshing while the tab is open. */
function useSeries<T>(url: string, pick: (json: T) => { points: Point[]; base: number | null }, everyMs: number) {
  const [state, setState] = useState<{ url: string; points: Point[]; base: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as T & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Chart failed (${res.status})`);
      setState({ url, ...pick(json) });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    // pick is a stable module-level function at every call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => document.visibilityState === "visible" && void load(), everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load, everyMs]);

  // Points from an earlier range stay hidden until the new range arrives.
  const fresh = state?.url === url ? state : null;
  return { points: fresh?.points ?? null, base: fresh?.base ?? null, error };
}

const pickHistory = (j: { points?: Point[]; base?: number | null }) => ({ points: j.points ?? [], base: j.base ?? null });
const pickBars = (j: { bars?: { t: string; c: number }[] }) => ({ points: (j.bars ?? []).map((b) => ({ t: b.t, v: b.c })), base: null });

/** Tells the parent which point the finger or pointer is on, so the headline can follow it. */
function HoverReport({ active, point, onHover }: { active: boolean; point: Point | null; onHover: (p: Point | null) => void }) {
  const p = active ? point : null;
  useEffect(() => onHover(p), [p, onHover]);
  return null;
}

function LineChart({ points, base, up, onHover }: { points: Point[]; base: number | null; up: boolean; onHover: (p: Point | null) => void }) {
  const color = up ? UP : DOWN;
  return (
    <div className="h-56 w-full touch-pan-y sm:h-64" onMouseLeave={() => onHover(null)} onTouchEnd={() => onHover(null)}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 0, bottom: 8, left: 0 }}>
          <defs>
            <linearGradient id={`pf-fill-${up ? "up" : "down"}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={["dataMin", "dataMax"]} />
          {base !== null && <ReferenceLine y={base} stroke="#9aa5b1" strokeDasharray="2 4" ifOverflow="extendDomain" />}
          <Tooltip
            cursor={{ stroke: "#9aa5b1", strokeWidth: 1 }}
            isAnimationActive={false}
            content={(props) => (
              <HoverReport
                active={Boolean(props.active)}
                point={((props.payload?.[0] as { payload?: Point } | undefined)?.payload as Point | undefined) ?? null}
                onHover={onHover}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={2}
            fill={`url(#pf-fill-${up ? "up" : "down"})`}
            isAnimationActive={false}
            dot={false}
            activeDot={{ r: 4, fill: color, stroke: "#ffffff", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function RangeTabs({ value, onChange, up }: { value: Range; onChange: (r: Range) => void; up: boolean }) {
  return (
    <div role="tablist" aria-label="Chart range" className="grid grid-cols-6 gap-1 border-b border-edge pb-2 sm:flex">
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          role="tab"
          aria-selected={value === r}
          onClick={() => onChange(r)}
          className={cn(
            "rounded-full px-1 py-1.5 text-[13px] font-semibold transition sm:min-w-12 sm:px-3",
            value === r ? (up ? "bg-green/10 text-green" : "bg-red/10 text-red") : "text-ink-dim hover:bg-black/5 hover:text-ink",
          )}
        >
          {r}
        </button>
      ))}
    </div>
  );
}

function ChartBody({ points, error, children }: { points: Point[] | null; error: string | null; children: ReactNode }) {
  if (error && !points) return <p className="grid h-56 place-items-center text-sm text-red sm:h-64">{error}</p>;
  if (!points) return <div className="grid h-56 place-items-center text-sm text-ink-faint sm:h-64 animate-pulse">Loading chart…</div>;
  if (points.length < 2) return <p className="grid h-56 place-items-center text-sm text-ink-faint sm:h-64">No history for this range yet.</p>;
  return <>{children}</>;
}

type Account = { equity: number; day_pl: number; day_pl_pct: number; cash: number; buying_power: number };

/** Big account value, the change for the chosen range, and the chart under it. */
export function PortfolioHero({
  account,
  positions,
  mode,
  marketOpen,
  loading,
  onRefresh,
  slot = "100k",
}: {
  account: Account;
  positions: PositionRow[];
  mode: "paper" | "live";
  marketOpen: boolean;
  loading: boolean;
  onRefresh: () => void;
  slot?: AlpacaSlot;
}) {
  const [range, setRange] = useState<Range>("1D");
  const [hover, setHover] = useState<Point | null>(null);
  const [open, setOpen] = useState(false);
  const { points, base, error } = useSeries(withAccountQuery(`/api/trading/history?range=${range}`, slot), pickHistory, range === "1D" ? 60_000 : 300_000);

  const value = hover?.v ?? account.equity;
  const change =
    hover || range !== "1D" ? changeFrom(range === "1D" ? base : (points?.[0]?.v ?? null), value) : { amount: account.day_pl, pct: account.day_pl_pct };
  const up = (change?.amount ?? 0) >= 0;
  const invested = positions.reduce((n, p) => n + p.market_value, 0);
  const openPl = positions.reduce((n, p) => n + p.unrealized_pl, 0);

  return (
    <div className="glass hud p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="label">Investing</span>
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
              mode === "live" ? "border-red/50 text-red" : "border-amber/50 text-amber",
            )}
          >
            {mode === "live" ? "Live" : "Paper"}
          </span>
          <span className={cn("text-[12px]", marketOpen ? "text-green" : "text-ink-faint")}>{marketOpen ? "Market open" : "Market closed"}</span>
        </div>
        <button type="button" onClick={onRefresh} className="text-ink-faint hover:text-ink" aria-label="Refresh trading data">
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
        </button>
      </div>

      <div className="mt-2" aria-live="polite">
        <div className="text-[34px] leading-tight font-semibold tabular-nums text-ink sm:text-[40px]">{usd(value)}</div>
        <div className={cn("mt-0.5 text-[15px] font-semibold tabular-nums", change ? tone(change.amount) : "text-ink-faint")}>
          {change ? `${signed(change.amount)} (${pctText(change.pct)})` : "—"}{" "}
          <span className="font-normal text-ink-dim">{hover ? whenText(hover.t, range) : RANGE_WORDS[range]}</span>
        </div>
      </div>

      <div className="mt-3">
        <ChartBody points={points} error={error}>
          <LineChart points={points ?? []} base={range === "1D" ? base : null} up={up} onHover={setHover} />
        </ChartBody>
        <RangeTabs
          value={range}
          up={up}
          onChange={(r) => {
            setHover(null);
            setRange(r);
          }}
        />
      </div>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="mt-1 flex w-full items-center justify-between py-3 text-left"
      >
        <span className="text-[15px] font-semibold text-ink">Buying power</span>
        <span className="flex items-center gap-2 text-[15px] tabular-nums text-ink">
          {usd(account.buying_power)}
          <ChevronDown className={cn("size-4 text-ink-faint transition", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <dl className="grid grid-cols-2 gap-3 border-t border-edge pt-3 sm:grid-cols-4">
          {[
            ["Cash", usd(account.cash), "text-ink"],
            ["Invested", usd(invested), "text-ink"],
            ["Open return", signed(openPl), tone(openPl)],
            ["Today", signed(account.day_pl), tone(account.day_pl)],
          ].map(([k, v, c]) => (
            <div key={k}>
              <dt className="text-[12px] text-ink-dim">{k}</dt>
              <dd className={cn("mt-0.5 text-[15px] font-semibold tabular-nums", c)}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function pillValue(p: PositionRow, mode: PillMode): { text: string; n: number } {
  switch (mode) {
    case "price":
      return { text: usd(p.current_price), n: p.day_pl };
    case "today": {
      const prior = p.market_value - p.day_pl;
      return { text: prior ? pctText(p.day_pl / prior) : signed(p.day_pl), n: p.day_pl };
    }
    case "total":
      return { text: pctText(p.unrealized_plpc), n: p.unrealized_pl };
    case "equity":
      return { text: usd(p.market_value), n: p.unrealized_pl };
  }
}

/** Positions split into stocks and options; each row opens its detail. */
export function HoldingsList({
  positions,
  selected,
  onSelect,
}: {
  positions: PositionRow[];
  selected: string | null;
  onSelect: (symbol: string) => void;
}) {
  const [pill, setPill] = useState<PillMode>("price");
  const groups = useMemo(() => {
    const sorted = [...positions].sort((a, b) => Math.abs(b.market_value) - Math.abs(a.market_value));
    const rows = sorted.map((p) => ({ p, h: describeHolding(p) }));
    return [
      { name: "Stocks", rows: rows.filter((r) => r.h.kind === "stock") },
      { name: "Options", rows: rows.filter((r) => r.h.kind === "option") },
    ].filter((g) => g.rows.length > 0);
  }, [positions]);

  return (
    <div className="glass hud p-4" aria-label="Your positions">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[17px] font-semibold text-ink">Positions</span>
        <button
          type="button"
          onClick={() => setPill(nextPill)}
          className="rounded-full border border-edge px-2.5 py-1 text-[12px] font-semibold text-ink-dim hover:text-ink"
          aria-label={`Showing ${PILL_WORDS[pill]}. Tap to change.`}
        >
          {PILL_WORDS[pill]}
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-ink-faint">No open positions.</p>
      ) : (
        groups.map((g) => (
          <div key={g.name} className="mt-3">
            <div className="border-b border-edge pb-1.5 text-[13px] font-semibold text-ink-dim">{g.name}</div>
            <ul>
              {g.rows.map(({ p, h }) => {
                const v = pillValue(p, pill);
                return (
                  <li key={p.symbol}>
                    <button
                      type="button"
                      onClick={() => onSelect(p.symbol)}
                      aria-current={selected === p.symbol}
                      className={cn(
                        "-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-black/[0.04]",
                        selected === p.symbol && "bg-black/[0.05]",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-semibold text-ink">{h.title}</span>
                        <span className="block truncate text-[12px] text-ink-dim">{h.subtitle}</span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-2.5 py-1.5 text-[13px] font-semibold tabular-nums text-white",
                          v.n < 0 ? "bg-red" : v.n > 0 ? "bg-green" : "bg-ink-faint",
                        )}
                      >
                        {v.text}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

/** One position up close: price, its chart over a range, and what you own. */
export function HoldingDetail({
  position,
  equity,
  onBack,
  actions,
  slot = "100k",
}: {
  position: PositionRow;
  equity: number;
  onBack: () => void;
  actions?: ReactNode;
  slot?: AlpacaSlot;
}) {
  const h = describeHolding(position);
  const [range, setRange] = useState<Range>("1D");
  const [hover, setHover] = useState<Point | null>(null);
  const { points, error } = useSeries(
    withAccountQuery(`/api/trading/bars?symbol=${encodeURIComponent(h.chartSymbol)}&range=${range}`, slot),
    pickBars,
    range === "1D" ? 30_000 : 300_000,
  );

  const isStock = h.kind === "stock";
  const perShareToday = position.qty ? position.day_pl / position.qty : 0;
  const first = points?.[0]?.v ?? null;
  // A stock's headline follows the chart; an option's headline is the contract, and the chart is the underlying.
  const headline = isStock ? (hover?.v ?? position.current_price) : position.current_price;
  const change = isStock
    ? !hover && range === "1D"
      ? changeFrom(position.current_price - perShareToday, position.current_price)
      : changeFrom(first, headline)
    : changeFrom(position.current_price - (position.qty ? position.day_pl / (position.qty * 100) : 0), position.current_price);
  const chartUp = points && points.length > 1 ? points[points.length - 1].v >= points[0].v : true;
  const up = isStock ? (change?.amount ?? 0) >= 0 : chartUp;
  const prior = position.market_value - position.day_pl;
  const cost = position.market_value - position.unrealized_pl;

  return (
    <div className="glass hud p-4 sm:p-5">
      <button type="button" onClick={onBack} className="-ml-1 flex items-center gap-1 text-[13px] font-semibold text-ink-dim hover:text-ink">
        <ChevronLeft className="size-4" /> Portfolio
      </button>
      <div className="mt-2 text-[15px] font-semibold text-ink-dim">{h.title}</div>
      <div aria-live="polite">
        <div className="text-[34px] leading-tight font-semibold tabular-nums text-ink sm:text-[40px]">{usd(headline)}</div>
        <div className={cn("mt-0.5 text-[15px] font-semibold tabular-nums", change ? tone(change.amount) : "text-ink-faint")}>
          {change ? `${signed(change.amount)} (${pctText(change.pct)})` : "—"}{" "}
          <span className="font-normal text-ink-dim">{isStock && hover ? whenText(hover.t, range) : isStock ? RANGE_WORDS[range] : "Today"}</span>
        </div>
      </div>

      {!isStock && (
        <div className="mt-3 flex items-baseline justify-between text-[13px] text-ink-dim">
          <span>{h.chartSymbol} share price</span>
          <span className="tabular-nums text-ink">
            {hover ? `${usd(hover.v)} · ${whenText(hover.t, range)}` : points?.length ? usd(points[points.length - 1].v) : ""}
          </span>
        </div>
      )}
      <div className="mt-2">
        <ChartBody points={points} error={error}>
          <LineChart points={points ?? []} base={null} up={up} onHover={setHover} />
        </ChartBody>
        <RangeTabs
          value={range}
          up={up}
          onChange={(r) => {
            setHover(null);
            setRange(r);
          }}
        />
      </div>

      <div className="mt-4 text-[17px] font-semibold text-ink">Your position</div>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        {[
          ["Your equity", usd(position.market_value), "text-ink"],
          [isStock ? "Shares" : "Contracts", String(position.qty), "text-ink"],
          [isStock ? "Average cost" : "Average cost per share", usd(position.avg_entry_price), "text-ink"],
          ["Portfolio diversity", equity ? `${((position.market_value / equity) * 100).toFixed(2)}%` : "—", "text-ink"],
          ["Today's return", `${signed(position.day_pl)}${prior ? ` (${pctText(position.day_pl / prior)})` : ""}`, tone(position.day_pl)],
          ["Total return", `${signed(position.unrealized_pl)} (${pctText(position.unrealized_plpc)})`, tone(position.unrealized_pl)],
          ["Cost basis", usd(cost), "text-ink"],
        ].map(([k, v, c]) => (
          <div key={k} className="border-t border-edge pt-2">
            <dt className="text-[12px] text-ink-dim">{k}</dt>
            <dd className={cn("mt-0.5 text-[15px] font-semibold tabular-nums", c)}>{v}</dd>
          </div>
        ))}
      </dl>
      {actions && <div className="mt-4 flex justify-end">{actions}</div>}
    </div>
  );
}

