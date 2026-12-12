"use client";

import { Bot, LayoutGrid, LogOut, KeyRound } from "lucide-react";
import type { AgentPublic, Card } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ago, statusColor } from "./format";
import { useNow } from "./useNow";

export function SectionRail({
  cards,
  agents,
  active,
  onSelect,
  canSignOut,
}: {
  cards: Card[];
  agents: AgentPublic[];
  active: string | null;
  onSelect: (s: string | null) => void;
  canSignOut: boolean;
}) {
  const now = useNow();
  const sections = [...new Set(cards.map((c) => c.section))].sort();
  const counts = (s: string | null) => (s ? cards.filter((c) => c.section === s).length : cards.length);
  const alerts = (s: string) => cards.filter((c) => c.section === s && (c.status === "alert" || c.status === "attention")).length;

  return (
    <nav className="glass hud flex flex-col gap-6 p-4" aria-label="Sections">
      <div>
        <div className="label mb-3 flex items-center gap-2">
          <LayoutGrid className="size-3.5" aria-hidden /> Sectors
        </div>
        <ul className="flex flex-col gap-1">
          {[null, ...sections].map((s) => {
            const isActive = active === s;
            const n = s ? alerts(s) : 0;
            return (
              <li key={s ?? "__all"}>
                <button
                  type="button"
                  onClick={() => onSelect(s)}
                  aria-pressed={isActive}
                  className={cn(
                    "group flex w-full items-center justify-between rounded-sm border-l-2 px-3 py-2 text-left text-sm transition-colors",
                    isActive
                      ? "border-cyan bg-cyan/10 text-ink"
                      : "border-transparent text-ink-dim hover:border-cyan/40 hover:bg-white/[0.03] hover:text-ink",
                  )}
                >
                  <span className="font-display text-[11px] tracking-[0.18em] uppercase">{s ?? "All"}</span>
                  <span className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    {n > 0 && <span className="size-1.5 rounded-full bg-amber" title={`${n} need attention`} />}
                    <span className="text-ink-faint">{String(counts(s)).padStart(2, "0")}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <div className="label mb-3 flex items-center gap-2">
          <Bot className="size-3.5" aria-hidden /> Crew
        </div>
        <ul className="flex flex-col gap-2.5">
          {agents.length === 0 && <li className="text-xs text-ink-faint">No agents yet</li>}
          {agents.map((a) => (
            <li key={a.name} className="flex items-center gap-2.5">
              <span
                className={cn("size-2 shrink-0 rounded-full", a.status === "busy" && "animate-pulse-dot")}
                style={{ background: statusColor(a.status), color: statusColor(a.status) }}
                aria-hidden
              />
              <span className="flex-1 truncate font-mono text-xs text-ink">{a.name}</span>
              <span className="font-mono text-[10px] text-ink-faint" suppressHydrationWarning>
                {now ? ago(a.last_seen_at, now) : ""}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {canSignOut && (
        <form action="/auth/signout" method="post" className="mt-auto flex items-center gap-5">
          <a href="/settings" className="flex items-center gap-2 text-xs text-ink-faint transition-colors hover:text-ink">
            <KeyRound className="size-3.5" aria-hidden /> Tokens
          </a>
          <button type="submit" className="flex items-center gap-2 text-xs text-ink-faint transition-colors hover:text-ink">
            <LogOut className="size-3.5" aria-hidden /> Sign out
          </button>
        </form>
      )}
    </nav>
  );
}
