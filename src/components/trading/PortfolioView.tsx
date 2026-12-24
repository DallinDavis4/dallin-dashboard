"use client";

import { ChevronDown, ChevronLeft, RefreshCw } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import {
  afterLastReset,
  allocationMix,
  changeFrom,
  defaultPositionTab,
  describeHolding,
  nextPill,
  PILL_WORDS,
  type PillMode,
  type Point,
  positionProgress,
  positionTab,
  type PositionTab,
  RANGE_WORDS,
  RANGES,
  type Range,
  spreadProgress,
  weekChange,
} from "@/lib/portfolio";
import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { groupStrategies } from "@/lib/robby/defined-risk";
import { formatExpiry } from "@/lib/robby/idea-display";
import { type PositionRow, usd } from "@/lib/trading-client";
import { cn } from "@/lib/utils";
import { AllocationRing } from "./AllocationRing";
import { GlassTabs } from "./GlassTabs";
import { Odometer } from "./Odometer";
import { PositionTabs } from "./PositionTabs";
import { PlMeter } from "./PlMeter";
import { RobbyFigure } from "./RobbyFigure";
import { TiltCard } from "./TiltCard";

const UP = "#2bff88";
const DOWN = "#ff4d6d";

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

function ChartTooltip({
  active,
  payload,
  range,
  onHover,
}: {
  active?: boolean;
  payload?: { payload?: Point }[];
  range: Range;
  onHover: (p: Point | null) => void;
}) {
  const point = (payload?.[0]?.payload as Point | undefined) ?? null;
  return (
    <>
      <HoverReport active={Boolean(active)} point={point} onHover={onHover} />
      {active && point ? (
        <div className="rounded-xl border border-white/15 bg-[rgba(8,12,24,0.82)] px-3 py-2 shadow-[0_12px_24px_-16px_rgba(0,0,0,0.9)] backdrop-blur-md">
          <div className="text-[11px] text-ink-dim">{whenText(point.t, range)}</div>
          <div className="text-[14px] font-semibold tabular-nums text-ink">{usd(point.v)}</div>
        </div>
      ) : null}
    </>
  );
}

function PulseDot({ cx, cy, color }: { cx?: number; cy?: number; color: string }) {
  if (cx == null || cy == null) return null;
  return (
    <g>
      <circle cx={cx} cy={cy} r="7" fill={color} opacity="0.22" className="origin-center animate-chart-pulse" style={{ transformBox: "fill-box", transformOrigin: "center" }} />
      <circle cx={cx} cy={cy} r="3.5" fill={color} stroke="#071018" strokeWidth="1.5" />
    </g>
  );
}

function LineChart({
  points,
  base,
  up,
  range,
  onHover,
}: {
  points: Point[];
  base: number | null;
  up: boolean;
  range: Range;
  onHover: (p: Point | null) => void;
}) {
  const color = up ? UP : DOWN;
  const reduce = useReducedMotion();
  const last = points.length - 1;
  return (
    <div className="h-48 w-full touch-pan-y sm:h-64" onMouseLeave={() => onHover(null)} onTouchEnd={() => onHover(null)}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
          <defs>
            <linearGradient id={`pf-fill-${up ? "up" : "down"}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.32} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={["dataMin", "dataMax"]} />
          {base !== null && <ReferenceLine y={base} stroke="#9aa5b1" strokeDasharray="2 4" ifOverflow="extendDomain" />}
          <Tooltip
            cursor={{ stroke: "rgba(219,231,255,0.45)", strokeWidth: 1, strokeDasharray: "3 4" }}
            isAnimationActive={false}
            content={(props) => (
              <ChartTooltip
                active={Boolean(props.active)}
                payload={props.payload as unknown as { payload?: Point }[] | undefined}
                range={range}
                onHover={onHover}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={2.2}
            fill={`url(#pf-fill-${up ? "up" : "down"})`}
            isAnimationActive={!reduce}
            animationDuration={420}
            dot={(props) => (props.index === last ? <PulseDot key="last" cx={props.cx} cy={props.cy} color={color} /> : <g key={props.index} />)}
            activeDot={{ r: 4, fill: color, stroke: "#ffffff", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function RangeTabs({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <GlassTabs
      id="chart-range"
      label="Chart range"
      value={value}
      onChange={onChange}
      options={RANGES.map((r) => ({ id: r, label: r }))}
      className="mt-1"
    />
  );
}

function ChartBody({ points, error, children }: { points: Point[] | null; error: string | null; children: ReactNode }) {
  if (error && !points) return <p className="grid h-48 place-items-center text-sm text-red sm:h-64">{error}</p>;
  if (!points) return <div className="grid h-48 place-items-center text-sm text-ink-faint sm:h-64 animate-pulse">Loading chart…</div>;
  if (points.length < 2) return <p className="grid h-48 place-items-center text-sm text-ink-faint sm:h-64">No history for this range yet.</p>;
  return <>{children}</>;
}

type Account = { equity: number; day_pl: number; day_pl_pct: number; cash: number; buying_power: number };

function Kpi({ label, text, toneClass }: { label: string; text: string; toneClass?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-white/8 bg-black/20 px-3 py-2">
      <div className="label !text-[9px] whitespace-nowrap">{label}</div>
      <Odometer text={text} className={cn("mt-1 max-w-full text-[15px] font-semibold sm:text-[16px]", toneClass ?? "text-ink")} />
    </div>
  );
}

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
  const history = useSeries(withAccountQuery(`/api/trading/history?range=${range}`, slot), pickHistory, range === "1D" ? 60_000 : 300_000);
  const week = useSeries(withAccountQuery("/api/trading/history?range=1W", slot), pickHistory, 300_000);
  const points = history.points ? afterLastReset(history.points, account.equity) : null;
  const base = range === "1D" ? history.base : (points?.[0]?.v ?? null);
  const error = history.error;

  const value = hover?.v ?? account.equity;
  const change =
    hover || range !== "1D" ? changeFrom(range === "1D" ? base : (points?.[0]?.v ?? null), value) : { amount: account.day_pl, pct: account.day_pl_pct };
  const up = (change?.amount ?? 0) >= 0;
  const weekPl = weekChange(week.points, account.equity);
  const mix = allocationMix(positions, account.cash);
  const invested = positions.reduce((n, p) => n + p.market_value, 0);
  const openPl = positions.reduce((n, p) => n + p.unrealized_pl, 0);
  const glow = account.day_pl > 0 ? "up" : account.day_pl < 0 ? "down" : "flat";

  return (
    <>
      <TiltCard glow={glow} className="h-full p-3 sm:p-4">
        <div className="relative z-10">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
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

          <div className="mt-2 grid grid-cols-2 gap-2" aria-live="polite">
            <Kpi label="Equity" text={usd(value)} />
            <Kpi label="Today's P/L" text={signed(account.day_pl)} toneClass={tone(account.day_pl)} />
            <Kpi label="Week P/L" text={weekPl ? signed(weekPl.amount) : "—"} toneClass={weekPl ? tone(weekPl.amount) : "text-ink-faint"} />
            <Kpi label="Cash" text={usd(account.cash)} />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <RobbyFigure dayPl={account.day_pl} status={account.day_pl >= 0 ? "Green day" : "Red day"} compact />
            <AllocationRing stocks={mix.stocks} spreads={mix.spreads} cash={mix.cash} />
          </div>
        </div>
      </TiltCard>

      <div className="glass hud h-full p-3 sm:p-4">
        <div className="label">Portfolio graph</div>
        <div className={cn("mt-2 text-[15px] font-semibold tabular-nums", change ? tone(change.amount) : "text-ink-faint")}>
          {change ? `${signed(change.amount)} (${pctText(change.pct)})` : "—"}{" "}
          <span className="font-normal text-ink-dim">{hover ? whenText(hover.t, range) : RANGE_WORDS[range]}</span>
        </div>
        <div className="mt-1">
          <ChartBody points={points} error={error}>
            <LineChart points={points ?? []} base={range === "1D" ? base : null} up={up} range={range} onHover={setHover} />
          </ChartBody>
          <RangeTabs
            value={range}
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
          className="mt-1 flex w-full items-center justify-between py-2 text-left"
        >
          <span className="text-[15px] font-semibold text-ink">Buying power</span>
          <span className="flex items-center gap-2 text-[15px] tabular-nums text-ink">
            {usd(account.buying_power)}
            <ChevronDown className={cn("size-4 text-ink-faint transition", open && "rotate-180")} />
          </span>
        </button>
        {open && (
          <dl className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3 sm:grid-cols-4">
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
    </>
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

function PositionRowButton({
  title,
  subtitle,
  meter,
  meterLabel,
  meterTone,
  pill,
  selected,
  onSelect,
}: {
  title: string;
  subtitle: string;
  meter: number;
  meterLabel: string;
  meterTone: "up" | "down" | "flat";
  pill: { text: string; n: number };
  selected: boolean;
  onSelect: () => void;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.li initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected}
        className={cn(
          "-mx-2 flex w-[calc(100%+1rem)] flex-col gap-1 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/[0.04]",
          selected && "bg-white/[0.06]",
        )}
      >
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-ink">{title}</span>
            <span className="block text-[11px] leading-snug text-ink-dim sm:text-[12px]">{subtitle}</span>
          </span>
          <span
            className={cn(
              "shrink-0 rounded-md px-2.5 py-1.5 text-[13px] font-semibold tabular-nums text-white",
              pill.n < 0 ? "bg-red" : pill.n > 0 ? "bg-green text-[#06210f]" : "bg-ink-faint",
            )}
          >
            {pill.text}
          </span>
        </span>
        <PlMeter value={meter} tone={meterTone} label={meterLabel} />
      </button>
    </motion.li>
  );
}


const EMPTY_TAB: Record<PositionTab, string> = {
  stocks: "No stocks.",
  options: "No options.",
  etfs: "No ETFs.",
  crypto: "No crypto.",
};

function HoldingRows({
  rows,
  pill,
  selected,
  onSelect,
}: {
  rows: { p: PositionRow; h: ReturnType<typeof describeHolding> }[];
  pill: PillMode;
  selected: string | null;
  onSelect: (symbol: string) => void;
}) {
  return (
    <ul>
      {rows.map(({ p, h }) => {
        const v = pillValue(p, pill);
        return (
          <PositionRowButton
            key={p.symbol}
            title={h.title}
            subtitle={h.subtitle}
            meter={positionProgress(p.unrealized_plpc)}
            meterLabel={`${h.title} total return`}
            meterTone={p.unrealized_pl > 0 ? "up" : p.unrealized_pl < 0 ? "down" : "flat"}
            pill={v}
            selected={selected === p.symbol}
            onSelect={() => onSelect(p.symbol)}
          />
        );
      })}
    </ul>
  );
}

/** Positions split into stocks, options, ETFs, and crypto; each row opens its detail. */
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
  const [picked, setPicked] = useState<PositionTab | null>(null);
  const grouped = useMemo(() => {
    const strategies = groupStrategies(positions);
    const claimed = new Set(strategies.flatMap((group) => group.legs.map((leg) => leg.symbol.toUpperCase())));
    const sorted = [...positions].sort((a, b) => Math.abs(b.market_value) - Math.abs(a.market_value));
    const rows = sorted.filter((p) => !claimed.has(p.symbol.toUpperCase())).map((p) => ({ p, h: describeHolding(p) }));
    const stocks: typeof rows = [];
    const etfs: typeof rows = [];
    const crypto: typeof rows = [];
    const options: typeof rows = [];
    for (const row of rows) {
      const tab = row.h.kind === "option" ? "options" : positionTab(row.p);
      if (tab === "options") options.push(row);
      else if (tab === "etfs") etfs.push(row);
      else if (tab === "crypto") crypto.push(row);
      else stocks.push(row);
    }
    return { stocks, etfs, crypto, options, strategies };
  }, [positions]);

  const counts = {
    stocks: grouped.stocks.length,
    options: grouped.strategies.length + grouped.options.length,
    etfs: grouped.etfs.length,
    crypto: grouped.crypto.length,
  };
  const tab = picked ?? defaultPositionTab(counts);
  const showOptionLabels = grouped.strategies.length > 0 && grouped.options.length > 0;

  return (
    <div className="glass hud h-full p-3 sm:p-4" aria-label="Your positions">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[17px] font-semibold text-ink">Positions</span>
        <button
          type="button"
          onClick={() => setPill(nextPill)}
          className="rounded-full border border-white/12 px-2.5 py-1 text-[12px] font-semibold text-ink-dim hover:text-ink"
          aria-label={`Showing ${PILL_WORDS[pill]}. Tap to change.`}
        >
          {PILL_WORDS[pill]}
        </button>
      </div>
      <PositionTabs id="alpaca-positions" value={tab} counts={counts} onChange={setPicked} />
      {counts[tab] === 0 ? (
        <p className="mt-3 text-sm text-ink-faint">{EMPTY_TAB[tab]}</p>
      ) : tab === "options" ? (
        <div className="mt-3 space-y-3">
          {grouped.strategies.length > 0 && (
            <div>
              {showOptionLabels && <div className="border-b border-white/10 pb-1.5 text-[13px] font-semibold text-ink-dim">Spreads</div>}
              <ul>
                {grouped.strategies.map((group) => {
                  const expirations = [...new Set(group.legs.map((leg) => leg.expiration).filter((d): d is string => Boolean(d)))].sort();
                  const lead = group.legs.find((leg) => leg.right !== "stock")?.symbol ?? group.legs[0]?.symbol ?? group.underlying;
                  const progress = spreadProgress(group.unrealized_pl_usd, group.max_loss_usd, group.max_profit_usd);
                  return (
                    <PositionRowButton
                      key={group.id}
                      title={`${group.underlying} ${group.label}`}
                      subtitle={`${expirations.map(formatExpiry).join(" / ") || "Open"} · max loss ${group.max_loss_usd == null ? "—" : usd(group.max_loss_usd)} · max profit ${group.max_profit_usd == null ? "Unlimited" : usd(group.max_profit_usd)}`}
                      meter={progress}
                      meterLabel={`${group.label} progress from max loss to max profit`}
                      meterTone={group.unrealized_pl_usd > 0 ? "up" : group.unrealized_pl_usd < 0 ? "down" : "flat"}
                      pill={{ text: signed(group.unrealized_pl_usd), n: group.unrealized_pl_usd }}
                      selected={selected === lead}
                      onSelect={() => onSelect(lead)}
                    />
                  );
                })}
              </ul>
            </div>
          )}
          {grouped.options.length > 0 && (
            <div>
              {showOptionLabels && <div className="border-b border-white/10 pb-1.5 text-[13px] font-semibold text-ink-dim">Single-leg</div>}
              <HoldingRows rows={grouped.options} pill={pill} selected={selected} onSelect={onSelect} />
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <HoldingRows
            rows={tab === "etfs" ? grouped.etfs : tab === "crypto" ? grouped.crypto : grouped.stocks}
            pill={pill}
            selected={selected}
            onSelect={onSelect}
          />
        </div>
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
      {!isStock && <div className="text-[12px] text-ink-dim">{h.subtitle}</div>}
      <div aria-live="polite">
        <Odometer text={usd(headline)} className="text-[34px] leading-tight font-semibold text-ink sm:text-[40px]" />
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
          <LineChart points={points ?? []} base={null} up={up} range={range} onHover={setHover} />
        </ChartBody>
        <RangeTabs
          value={range}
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
          <div key={k} className="border-t border-white/10 pt-2">
            <dt className="text-[12px] text-ink-dim">{k}</dt>
            <dd className={cn("mt-0.5 text-[15px] font-semibold tabular-nums", c)}>{v}</dd>
          </div>
        ))}
      </dl>
      {actions && <div className="mt-4 flex justify-end">{actions}</div>}
    </div>
  );
}
