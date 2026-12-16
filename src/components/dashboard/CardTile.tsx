"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Card, MetricReading } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CountUp } from "./CountUp";
import { ago, statusColor } from "./format";
import { Sparkline } from "./Sparkline";
import { sectionFigure } from "./space";
import { useNow } from "./useNow";

export function CardTile({ card, series, flash }: { card: Card; series: MetricReading[]; flash: boolean }) {
  const reduce = useReducedMotion();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const act = async (action: "done" | "remove") => {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/cards", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, key: card.key }),
      });
    } catch {}
    setBusy(false);
  };
  const color = statusColor(card.status);
  const d = card.data ?? {};
  const value = typeof d.value === "number" ? d.value : null;
  const unit = typeof d.unit === "string" ? d.unit : null;
  const delta = typeof d.delta === "string" ? d.delta : null;
  const progress = typeof d.progress === "number" ? Math.max(0, Math.min(1, d.progress)) : null;
  const items = Array.isArray(d.items) ? (d.items.filter((x) => typeof x === "string") as string[]) : [];

  return (
    <motion.article
      initial={false}
      animate={
        flash && !reduce
          ? { boxShadow: ["0 0 0 0 rgba(60,242,255,0)", "0 0 36px 2px rgba(60,242,255,0.38)", "0 0 0 0 rgba(60,242,255,0)"] }
          : {}
      }
      transition={{ duration: 2.2, ease: "easeOut" }}
      className={cn("glass hud flex min-h-[180px] flex-col gap-3 p-4", flash && "border-cyan/60")}
      aria-label={card.title}
    >
      <header className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- remote 3D art, shown as is */}
        <img src={sectionFigure(card.section)} alt="" aria-hidden loading="lazy" className="-ml-1 -mt-1 size-12 shrink-0 object-contain" />
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="label !text-[9px] truncate">{card.section}</div>
          <h3 className="mt-1 truncate font-display text-[13px] font-medium tracking-[0.14em] text-ink uppercase">{card.title}</h3>
        </div>
        <span
          className="flex shrink-0 items-center gap-1.5 rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.2em] uppercase"
          style={{ color, borderColor: `color-mix(in srgb, ${color} 40%, transparent)` }}
        >
          <span className="size-1.5 rounded-full" style={{ background: color }} aria-hidden />
          {card.status}
        </span>
      </header>

      {value !== null && (
        <div className="flex items-baseline gap-2">
          <CountUp value={value} className="font-mono text-4xl font-medium tabular-nums text-ink [text-shadow:0_0_24px_rgba(60,242,255,0.25)]" />
          {unit && <span className="text-xs text-ink-dim">{unit}</span>}
          {delta && <span className="ml-auto font-mono text-[11px] text-green">{delta}</span>}
        </div>
      )}

      {series.length > 1 && <Sparkline points={series} />}

      {progress !== null && (
        <div>
          <div className="mb-1 flex justify-between font-mono text-[10px] text-ink-dim">
            <span>PROGRESS</span>
            <span className="tabular-nums">{Math.round(progress * 100)}%</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/5">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-violet to-cyan"
              initial={false}
              animate={{ width: `${progress * 100}%` }}
              transition={{ duration: reduce ? 0 : 0.9, ease: "easeOut" }}
            />
          </div>
        </div>
      )}

      {card.body && <p className="text-sm leading-relaxed text-ink-dim">{card.body}</p>}

      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.slice(0, 5).map((it, i) => (
            <li key={i} className="flex gap-2 text-sm text-ink/85">
              <span className="font-mono text-cyan/60">›</span>
              <span>{it}</span>
            </li>
          ))}
        </ul>
      )}

      <footer className="mt-auto flex items-center justify-between gap-2 pt-1 font-mono text-[10px] text-ink-faint">
        <span className="truncate">{card.updated_by ?? "—"}</span>
        <span suppressHydrationWarning>{now ? ago(card.updated_at, now) : ""}</span>
        <span className="flex shrink-0 gap-1.5">
          <button
            type="button"
            onClick={() => act("done")}
            disabled={busy || card.status === "done"}
            aria-label={`Mark ${card.title} done`}
            title="Mark done"
            className="grid size-8 place-items-center rounded-sm border border-green/40 text-sm text-green transition hover:bg-green/10 disabled:opacity-40"
          >
            ✓
          </button>
          <button
            type="button"
            onClick={() => act("remove")}
            disabled={busy}
            aria-label={`Remove ${card.title}`}
            title="Remove card"
            className="grid size-8 place-items-center rounded-sm border border-white/15 text-sm text-ink-dim transition hover:border-red/60 hover:text-red disabled:opacity-40"
          >
            ✕
          </button>
        </span>
      </footer>
    </motion.article>
  );
}
