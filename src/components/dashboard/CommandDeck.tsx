"use client";

/* eslint-disable @next/next/no-img-element -- remote 3D art, shown as is */
import type { AgentPublic } from "@/lib/types";
import { cn } from "@/lib/utils";
import { statusColor } from "./format";
import { SPACE } from "./space";

/** Home-page banner: 3D agents at their stations on the ship's command deck, with the live crew on top. Visual only. */
export function CommandDeck({ agents }: { agents: AgentPublic[] }) {
  return (
    <section
      className="glass hud relative h-44 overflow-hidden p-0 sm:h-56 xl:h-64"
      aria-label="Command deck"
    >
      <img
        src={SPACE.commandDeck}
        alt="3D agents working at holographic consoles on a spaceship command deck"
        className="absolute inset-0 size-full animate-drift object-cover"
      />
      {/* A soft light sweeping across the consoles. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-sweep bg-[linear-gradient(90deg,transparent,rgba(60,242,255,0.10),transparent)] mix-blend-screen"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(2,3,10,0.55),transparent_35%,transparent_60%,rgba(2,3,10,0.6))]" />

      <div className="relative flex h-full flex-col justify-between">
        <div className="flex items-center justify-between gap-3 px-5 py-3">
          <span className="label !text-cyan">Command deck · crew at stations</span>
          <span className="font-mono text-[11px] text-ink-dim">
            {agents.length} {agents.length === 1 ? "agent" : "agents"}
          </span>
        </div>
        {agents.length > 0 && (
          <ul className="flex flex-wrap items-center gap-2 px-5 py-4">
            {agents.slice(0, 6).map((a) => (
              <li
                key={a.name}
                className="flex items-center gap-2 rounded-md border border-white/15 bg-[rgba(2,3,10,0.75)] px-3 py-1.5 backdrop-blur-sm"
              >
                <span
                  aria-hidden
                  className={cn("size-2 shrink-0 rounded-full", a.status === "busy" && "animate-pulse-dot")}
                  style={{ background: statusColor(a.status), color: statusColor(a.status) }}
                />
                <span className="font-mono text-xs text-ink">{a.name}</span>
                <span className="font-mono text-[10px] text-ink-faint">· {a.status}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
