"use client";

import type { AgentPublic } from "@/lib/types";
import { cn } from "@/lib/utils";
import { statusColor } from "./format";
import { SPACE } from "./space";

/** Home-page banner: a glass command deck with orbital crew nodes instead of walking sprites. */
export function CommandDeck({ agents }: { agents: AgentPublic[] }) {
  const crew = agents.slice(0, 6);
  return (
    <section className="glass hud relative h-48 overflow-hidden p-0 sm:h-56 xl:h-64" aria-label="Command deck">
      <div
        aria-hidden
        className="absolute inset-0 bg-cover bg-center opacity-45"
        style={{ backgroundImage: `url(${SPACE.commandDeck})` }}
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(2,3,10,0.72),rgba(2,3,10,0.28)_42%,rgba(2,3,10,0.78))]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-sweep bg-[linear-gradient(90deg,transparent,rgba(60,242,255,0.10),transparent)] mix-blend-screen"
      />

      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-10 bottom-14 flex items-center justify-center gap-4 px-4 sm:gap-8">
        <svg viewBox="0 0 220 120" className="hidden h-24 w-44 opacity-90 sm:block">
          <defs>
            <radialGradient id="deck-core" cx="50%" cy="45%" r="50%">
              <stop offset="0%" stopColor="#9be7ff" stopOpacity="0.95" />
              <stop offset="55%" stopColor="#3cf2ff" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#3cf2ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="110" cy="62" rx="78" ry="28" fill="none" stroke="rgba(60,242,255,0.4)" strokeWidth="1.2" className="deck-orbit" />
          <ellipse cx="110" cy="62" rx="50" ry="18" fill="none" stroke="rgba(139,92,246,0.4)" strokeWidth="1" className="deck-orbit-rev" />
          <circle cx="110" cy="60" r="22" fill="url(#deck-core)" />
          <circle cx="110" cy="60" r="8" fill="#071018" stroke="rgba(186,230,255,0.55)" strokeWidth="1.4" />
          <circle cx="110" cy="60" r="3" fill="#3cf2ff" />
        </svg>
        <div className="flex items-end justify-center gap-3 sm:gap-5">
          {crew.map((agent, index) => (
            <CrewNode key={agent.name} agent={agent} index={index} />
          ))}
        </div>
      </div>

      <div className="pointer-events-none relative flex h-full flex-col justify-between [&>*]:pointer-events-auto">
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
                className="flex items-center gap-2 rounded-full border border-white/15 bg-[rgba(2,3,10,0.72)] px-3 py-1.5 backdrop-blur-sm"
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

function CrewNode({ agent, index }: { agent: AgentPublic; index: number }) {
  const color = statusColor(agent.status);
  return (
    <div className="deck-node flex flex-col items-center gap-1" style={{ animationDelay: `${index * -1.4}s` }}>
      <span
        className="grid size-9 place-items-center rounded-full border border-white/20 bg-[rgba(7,12,24,0.82)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_16px_-10px_rgba(0,0,0,0.8)] sm:size-10"
        style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,0.18), 0 0 16px -6px ${color}` }}
      >
        <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
          <defs>
            <linearGradient id={`crew-${agent.name}`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.7" />
              <stop offset="45%" stopColor={color} />
              <stop offset="100%" stopColor="#102038" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="11" fill={`url(#crew-${agent.name})`} />
          <ellipse cx="16" cy="14" rx="6.5" ry="4.2" fill="#d7f7ff" opacity="0.9" />
          <ellipse cx="13.5" cy="12.6" rx="2.4" ry="1.3" fill="#ffffff" opacity="0.8" />
        </svg>
      </span>
      <span className="hidden max-w-20 truncate font-mono text-[10px] text-ink-dim sm:block">{agent.name}</span>
    </div>
  );
}
