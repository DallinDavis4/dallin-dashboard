"use client";

/* eslint-disable @next/next/no-img-element -- remote 3D art, shown as is */
import type { Card } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ago, usd } from "./format";
import { SPACE } from "./space";
import { useNow } from "./useNow";

/** Cards whose numbers the telemetry panel shows, so the "All" grid can leave the duplicates out. */
export const TELEMETRY_KEYS = { balance: "trading-balance", pnl: "trading-pnl", positions: "trading-positions" } as const;
export const TELEMETRY_ONLY = new Set<string>([TELEMETRY_KEYS.balance, TELEMETRY_KEYS.pnl]);

const num = (c: Card | undefined) => (typeof c?.data?.value === "number" ? c.data.value : null);

/** Top of the "All" view: the trading telemetry. Jarvis stays in the small dock at the bottom of the screen. */
export function HeroDeck({ cards }: { cards: Card[] }) {
  const byKey = (k: string) => cards.find((c) => c.key === k);
  const balance = byKey(TELEMETRY_KEYS.balance);
  const pnl = byKey(TELEMETRY_KEYS.pnl);
  const positions = byKey(TELEMETRY_KEYS.positions);
  if (!balance && !pnl && !positions) return null;
  return <Telemetry balance={balance} pnl={pnl} positions={positions} />;
}

function Telemetry({ balance, pnl, positions }: { balance?: Card; pnl?: Card; positions?: Card }) {
  const now = useNow();
  const bal = num(balance);
  const p = num(pnl);
  const pos = num(positions);
  const newest = [balance, pnl, positions]
    .map((c) => c?.updated_at)
    .filter((x): x is string => Boolean(x))
    .sort()
    .at(-1);
  const pnlColor = p === null ? "var(--color-ink)" : p < 0 ? "var(--color-amber)" : "var(--color-green)";

  return (
    <section className="glass hud flex flex-col gap-4 px-4 py-4 sm:gap-5 sm:px-5 sm:py-5 lg:px-6" aria-label="Trading telemetry">
      <div className="flex items-center justify-between gap-3">
        <span className="label">Telemetry · Trading</span>
        <span className="font-mono text-[11px] text-ink-faint" suppressHydrationWarning>
          {now && newest ? `updated ${ago(newest, now)}` : ""}
        </span>
      </div>
      <div className="flex items-start gap-4">
        {/* phone: balance across the top, P&L and positions side by side under it */}
        <div className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-3">
          <Readout
            label="Account balance"
            value={bal === null ? "–" : usd(bal)}
            note={balance?.body}
            edge="var(--color-cyan)"
            className="col-span-2 sm:col-span-1"
          />
          <Readout
            label="P&L today"
            value={p === null ? "–" : `${p > 0 ? "+" : ""}${usd(p)}`}
            note={pnl?.body}
            edge={pnlColor}
            color={pnlColor}
          />
          <Readout label="Open positions" value={pos === null ? "–" : String(pos)} note={positions?.body} edge="var(--color-violet)" />
        </div>
        <img src={SPACE.globe} alt="" aria-hidden className="hidden size-32 shrink-0 object-contain opacity-90 md:block" />
      </div>
    </section>
  );
}

function Readout({
  label,
  value,
  note,
  edge,
  color,
  className,
}: {
  label: string;
  value: string;
  note?: string | null;
  edge: string;
  color?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex min-w-0 flex-col gap-1.5 border-l pl-3 sm:gap-2 sm:pl-4", className)}
      style={{ borderColor: `color-mix(in srgb, ${edge} 40%, transparent)` }}
    >
      <span className="label !text-[9px]">{label}</span>
      <span
        className="truncate font-mono text-2xl font-medium tabular-nums sm:text-3xl text-ink [text-shadow:0_0_24px_rgba(60,242,255,0.25)] xl:text-[34px]"
        style={color ? { color } : undefined}
      >
        {value}
      </span>
      {note && <span className="line-clamp-2 font-mono text-[11px] text-ink-faint">{note}</span>}
    </div>
  );
}
