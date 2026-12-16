"use client";

/* eslint-disable @next/next/no-img-element -- remote 3D art, shown as is */
import type { Card } from "@/lib/types";
import { toggleJarvis, useJarvis } from "@/components/voice/jarvisSignal";
import { ago, usd } from "./format";
import { SPACE } from "./space";
import { useNow } from "./useNow";

/** Cards whose numbers the telemetry panel shows, so the "All" grid can leave the duplicates out. */
export const TELEMETRY_KEYS = { balance: "trading-balance", pnl: "trading-pnl", positions: "trading-positions" } as const;
export const TELEMETRY_ONLY = new Set<string>([TELEMETRY_KEYS.balance, TELEMETRY_KEYS.pnl]);

const num = (c: Card | undefined) => (typeof c?.data?.value === "number" ? c.data.value : null);

/** Top of the "All" view: the Jarvis core and the trading telemetry. */
export function HeroDeck({ cards }: { cards: Card[] }) {
  const byKey = (k: string) => cards.find((c) => c.key === k);
  const balance = byKey(TELEMETRY_KEYS.balance);
  const pnl = byKey(TELEMETRY_KEYS.pnl);
  const positions = byKey(TELEMETRY_KEYS.positions);
  const hasTelemetry = Boolean(balance || pnl || positions);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(240px,300px)_1fr]">
      <JarvisCore />
      {hasTelemetry && <Telemetry balance={balance} pnl={pnl} positions={positions} />}
    </div>
  );
}

function JarvisCore() {
  const j = useJarvis();
  return (
    <button
      type="button"
      onClick={() => toggleJarvis()}
      disabled={j.busy}
      aria-label={j.live ? "End voice session with Jarvis" : "Talk to Jarvis"}
      className="glass hud group flex flex-col items-center justify-center gap-3 px-6 py-6 text-center shadow-[0_0_60px_-10px_rgba(60,242,255,0.25)] transition hover:border-cyan/40 disabled:cursor-wait"
    >
      <img
        src={SPACE.planet}
        alt=""
        className="size-44 object-contain drop-shadow-[0_0_30px_rgba(60,242,255,0.35)] transition duration-500 group-hover:scale-[1.04] group-hover:brightness-110 lg:size-48"
      />
      <span className="font-display text-[13px] font-semibold tracking-[0.32em] text-ink">JARVIS</span>
      <span className="label !text-[9px] !tracking-[0.3em]" style={{ color: j.tone }}>
        {j.label === "JARVIS" ? "TAP TO TALK" : j.label}
      </span>
    </button>
  );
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
    <section className="glass hud flex flex-col gap-5 px-5 py-5 lg:px-6" aria-label="Trading telemetry">
      <div className="flex items-center justify-between gap-3">
        <span className="label">Telemetry · Trading</span>
        <span className="font-mono text-[11px] text-ink-faint" suppressHydrationWarning>
          {now && newest ? `updated ${ago(newest, now)}` : ""}
        </span>
      </div>
      <div className="flex items-start gap-4">
        <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
          <Readout label="Account balance" value={bal === null ? "–" : usd(bal)} note={balance?.body} edge="var(--color-cyan)" />
          <Readout
            label="P&L today"
            value={p === null ? "–" : `${p > 0 ? "+" : ""}${usd(p)}`}
            note={pnl?.body}
            edge={pnlColor}
            color={pnlColor}
          />
          <Readout label="Open positions" value={pos === null ? "–" : String(pos)} note={positions?.body} edge="var(--color-violet)" />
        </div>
        <img src={SPACE.globe} alt="" aria-hidden className="hidden size-32 shrink-0 object-contain opacity-90 xl:block" />
      </div>
    </section>
  );
}

function Readout({ label, value, note, edge, color }: { label: string; value: string; note?: string | null; edge: string; color?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 border-l pl-4" style={{ borderColor: `color-mix(in srgb, ${edge} 40%, transparent)` }}>
      <span className="label !text-[9px]">{label}</span>
      <span
        className="truncate font-mono text-3xl font-medium tabular-nums text-ink [text-shadow:0_0_24px_rgba(60,242,255,0.25)] xl:text-[34px]"
        style={color ? { color } : undefined}
      >
        {value}
      </span>
      {note && <span className="line-clamp-2 font-mono text-[11px] text-ink-faint">{note}</span>}
    </div>
  );
}
