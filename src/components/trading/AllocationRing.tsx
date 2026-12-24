"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const SLICES = [
  { key: "stocks", label: "Stocks", color: "#3cf2ff" },
  { key: "spreads", label: "Option Spreads", color: "#8b5cf6" },
  { key: "cash", label: "Cash", color: "#2bff88" },
] as const;

type SliceKey = (typeof SLICES)[number]["key"];

function arc(cx: number, cy: number, r: number, start: number, end: number): string {
  const a0 = (start - 0.25) * Math.PI * 2;
  const a1 = (end - 0.25) * Math.PI * 2;
  const x0 = cx + r * Math.cos(a0);
  const y0 = cy + r * Math.sin(a0);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy + r * Math.sin(a1);
  const large = end - start > 0.5 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

/** 3D-styled allocation ring for stocks, option spreads, and cash. */
export function AllocationRing({ stocks, spreads, cash }: { stocks: number; spreads: number; cash: number }) {
  const [hot, setHot] = useState<SliceKey | null>(null);
  const values: Record<SliceKey, number> = { stocks: Math.max(0, stocks), spreads: Math.max(0, spreads), cash: Math.max(0, cash) };
  const total = values.stocks + values.spreads + values.cash;
  const parts = SLICES.reduce<
    { key: SliceKey; label: string; color: string; share: number; start: number; end: number; amount: number }[]
  >((list, slice) => {
    const share = total > 0 ? values[slice.key] / total : 0;
    const start = list.at(-1)?.end ?? 0;
    list.push({ ...slice, share, start, end: start + share, amount: values[slice.key] });
    return list;
  }, []);
  const focus = parts.find((p) => p.key === hot) ?? null;

  return (
    <div
      className="flex items-center gap-3"
      onMouseLeave={() => setHot(null)}
      style={{ perspective: 700 }}
    >
      <div
        className="relative size-[76px] shrink-0 transition-transform duration-200 sm:size-[92px]"
        style={{ transform: hot ? "rotateX(12deg) rotateY(-10deg)" : "rotateX(8deg) rotateY(-6deg)", transformStyle: "preserve-3d" }}
      >
        <svg viewBox="0 0 92 92" className="size-full drop-shadow-[0_10px_12px_rgba(0,0,0,0.45)]" aria-hidden>
          <circle cx="46" cy="46" r="30" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="12" />
          {parts.map((part) =>
            part.share <= 0 ? null : (
              <path
                key={part.key}
                d={arc(46, 46, 30, part.start, Math.max(part.start + 0.001, part.end - 0.008))}
                fill="none"
                stroke={part.color}
                strokeWidth={hot === part.key ? 14 : 11}
                strokeLinecap="butt"
                opacity={hot && hot !== part.key ? 0.35 : 1}
                onMouseEnter={() => setHot(part.key)}
              />
            ),
          )}
          <circle cx="46" cy="46" r="20" fill="rgba(7,11,22,0.82)" />
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="text-[10px] text-ink-faint">{focus ? focus.label : "Mix"}</div>
            <div className="text-[11px] font-semibold tabular-nums text-ink">{focus ? `${Math.round(focus.share * 100)}%` : total ? "100%" : "—"}</div>
          </div>
        </div>
      </div>
      <ul className="min-w-0 space-y-1">
        {parts.map((part) => (
          <li key={part.key}>
            <button
              type="button"
              onMouseEnter={() => setHot(part.key)}
              onFocus={() => setHot(part.key)}
              className={cn("flex w-full items-center gap-2 text-left text-[12px]", hot === part.key ? "text-ink" : "text-ink-dim")}
            >
              <span className="size-2 rounded-full" style={{ background: part.color }} />
              <span className="truncate">{part.label}</span>
              <span className="ml-auto tabular-nums">{total ? `${Math.round(part.share * 100)}%` : "—"}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
