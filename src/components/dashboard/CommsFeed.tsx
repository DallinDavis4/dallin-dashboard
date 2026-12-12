"use client";

import { AlertTriangle, CheckCircle2, ExternalLink, Radio } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Activity } from "@/lib/types";
import { mtTime } from "./format";

const KIND = {
  update: { icon: Radio, color: "var(--color-cyan)" },
  alert: { icon: AlertTriangle, color: "var(--color-amber)" },
  done: { icon: CheckCircle2, color: "var(--color-green)" },
} as const;

export function CommsFeed({ items, fresh }: { items: Activity[]; fresh: Set<string> }) {
  const reduce = useReducedMotion();
  return (
    <aside className="glass hud flex min-h-0 flex-col" aria-label="Live activity">
      <div className="flex items-center justify-between border-b border-edge px-4 py-3">
        <span className="label">Comms feed</span>
        <span className="font-mono text-[10px] text-ink-faint">{items.length} msgs</span>
      </div>
      <ol className="scrollbar-thin flex-1 overflow-y-auto px-2 py-2" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((a) => {
            const k = KIND[a.kind as keyof typeof KIND] ?? KIND.update;
            const Icon = k.icon;
            const isFresh = fresh.has(a.id);
            return (
              <motion.li
                key={a.id}
                layout={!reduce}
                initial={reduce ? false : { opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: "easeOut" }}
                className="relative overflow-hidden rounded-sm px-2 py-2.5 hover:bg-white/[0.025]"
              >
                {isFresh && !reduce && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 animate-scan bg-gradient-to-b from-transparent via-cyan/20 to-transparent"
                  />
                )}
                <div className="flex items-start gap-2.5">
                  <Icon className="mt-0.5 size-3.5 shrink-0" style={{ color: k.color }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 font-mono text-[10px] text-ink-faint">
                      <span className="tabular-nums" suppressHydrationWarning>
                        {mtTime(a.created_at)}
                      </span>
                      <span className="text-violet/90">{a.agent ?? a.source}</span>
                      {a.card_key && <span className="truncate">#{a.card_key}</span>}
                    </div>
                    <div className="mt-0.5 text-sm text-ink">{a.title}</div>
                    {a.body && <div className="mt-0.5 text-xs leading-relaxed text-ink-dim">{a.body}</div>}
                    {a.link && (
                      <a
                        href={a.link}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="mt-1 inline-flex items-center gap-1 text-xs text-cyan/80 hover:text-cyan"
                      >
                        Open <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                  </div>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
        {items.length === 0 && <li className="px-2 py-6 text-center text-xs text-ink-faint">No transmissions yet</li>}
      </ol>
    </aside>
  );
}
