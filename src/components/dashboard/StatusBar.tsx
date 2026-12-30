"use client";

import { Radio, Satellite } from "lucide-react";
import type { AgentPublic } from "@/lib/types";
import type { LinkState } from "@/hooks/useLiveDashboard";
import { ago, mtClock, mtDate } from "./format";
import { useNow } from "./useNow";

const LINK_TEXT: Record<LinkState, { label: string; color: string }> = {
  connecting: { label: "LINKING", color: "var(--color-amber)" },
  live: { label: "LIVE", color: "var(--color-green)" },
  offline: { label: "SIGNAL LOST", color: "var(--color-red)" },
};

export function StatusBar({
  agents,
  link,
  lastSync,
  mode,
}: {
  agents: AgentPublic[];
  link: LinkState;
  lastSync: string;
  mode: "demo" | "supabase";
}) {
  const now = useNow();
  const online = agents.filter((a) => a.status !== "down" && a.last_seen_at && now && now - new Date(a.last_seen_at).getTime() < 15 * 60_000);
  const l = LINK_TEXT[link];
  const clock = now ? mtClock(now) : null;

  return (
    <header className="glass hud flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 sm:gap-x-8 sm:gap-y-3 sm:px-5 sm:py-3">
      <div className="flex items-center gap-2 sm:gap-3">
        <Satellite className="size-4 text-cyan sm:size-5" strokeWidth={1.5} aria-hidden />
        <div>
          <div className="font-display text-[12px] font-semibold tracking-[0.24em] text-ink sm:text-[13px] sm:tracking-[0.32em]">MISSION CONTROL</div>
          <div className="label hidden !text-[9px] !tracking-[0.3em] sm:block">Work deck · Dallin</div>
        </div>
      </div>

      <div className="flex items-baseline gap-1.5 max-sm:ml-auto sm:gap-3" aria-label="Mountain Time">
        <span className="font-mono text-lg tabular-nums text-cyan [text-shadow:0_0_18px_rgba(60,242,255,0.45)] sm:text-2xl" suppressHydrationWarning>
          {clock ? clock.time : "--:--:--"}
        </span>
        <span className="font-display text-xs tracking-[0.2em] text-cyan" suppressHydrationWarning>
          {clock?.period}
        </span>
        <span className="label hidden sm:inline">{now ? `${mtDate(new Date(now))} · MT` : "MT"}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:w-full max-sm:justify-between max-sm:border-t max-sm:border-white/[0.06] max-sm:pt-2 sm:ml-auto sm:gap-x-7">
        <Stat label="Agents online">
          <span className="text-violet">{now ? online.length : "–"}</span>
          <span className="text-ink-faint">/{agents.length}</span>
        </Stat>
        <Stat label="Last sync">
          <span suppressHydrationWarning>{now ? ago(lastSync, now) : "–"}</span>
        </Stat>
        <div className="flex items-center gap-2" role="status" aria-live="polite">
          <span className="relative inline-block size-2 rounded-full animate-pulse-dot" style={{ background: l.color, color: l.color }} />
          <span className="font-display text-[11px] tracking-[0.25em]" style={{ color: l.color }}>
            {l.label}
          </span>
          {mode === "demo" && (
            <span className="ml-1 flex items-center gap-1 rounded-sm border border-amber/40 px-1.5 py-0.5 font-display text-[9px] tracking-[0.2em] text-amber">
              <Radio className="size-3" aria-hidden /> DEMO DATA
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start leading-tight sm:items-end">
      <span className="label !text-[9px]">{label}</span>
      <span className="font-mono text-sm tabular-nums">{children}</span>
    </div>
  );
}
