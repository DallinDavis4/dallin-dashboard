"use client";

import { useMemo } from "react";
import type { AgentPublic } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ComputerRoom } from "./computer-room/ComputerRoom";
import type { CrewMember } from "./computer-room/scene";
import { statusColor } from "./format";
import { SPACE } from "./space";

/** How many robots the room shows at most, and at least (helper bots fill the gaps). */
const MAX_CREW = 8;
const MIN_CREW = 5;
/** Crew chips shown over the room on a phone (the rest are in the crew list). */
const PHONE_CHIPS = 3;

/**
 * Home-page banner: the command deck in 3D, where a white android for each live agent walks between consoles and server racks and
 * gets to work, with the live crew listed on top. Visual only.
 */
export function CommandDeck({ agents }: { agents: AgentPublic[] }) {
  const crewKey = agents
    .slice(0, MAX_CREW)
    .map((a) => `${a.name}:${a.status}`)
    .join("|");
  const crew = useMemo<CrewMember[]>(() => {
    const named = crewKey
      ? crewKey.split("|").map((pair) => {
          const at = pair.lastIndexOf(":");
          return { name: pair.slice(0, at), status: pair.slice(at + 1) };
        })
      : [];
    const helpers = Array.from({ length: Math.max(0, MIN_CREW - named.length) }, (_, i) => ({
      name: "",
      status: i % 2 ? "idle" : "busy",
    }));
    return [...named, ...helpers];
  }, [crewKey]);

  return (
    <section
      className="glass hud relative h-64 overflow-hidden p-0 sm:h-80 xl:h-[22rem]"
      aria-label="Command deck: the android crew working at consoles and server racks"
    >
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_62%,rgba(139,92,246,0.12),transparent_68%)]" />
      <ComputerRoom crew={crew} fallback={SPACE.commandDeck} />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(2,3,10,0.42),transparent_18%,transparent_82%,rgba(2,3,10,0.5))]" />

      <div className="pointer-events-none relative flex h-full flex-col justify-between [&>*]:pointer-events-auto">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5 sm:py-3">
          <span className="label !text-cyan max-sm:text-[9px] max-sm:tracking-[0.16em]">Command deck · crew at stations</span>
          <span className="shrink-0 font-mono text-[11px] text-ink-dim">
            {agents.length} {agents.length === 1 ? "agent" : "agents"}
          </span>
        </div>
        {agents.length > 0 && (
          <ul className="flex flex-wrap items-center gap-1.5 px-3 py-2.5 sm:gap-2 sm:px-5 sm:py-4">
            {agents.slice(0, 6).map((a, i) => (
              <li
                key={a.name}
                className={cn(
                  "flex items-center gap-1.5 rounded-md border border-white/15 bg-[rgba(2,3,10,0.75)] px-2 py-1 backdrop-blur-sm sm:gap-2 sm:px-3 sm:py-1.5",
                  // a phone shows the first three so the chips don't cover the room
                  i >= PHONE_CHIPS && "max-sm:hidden",
                )}
              >
                <span
                  aria-hidden
                  className={cn("size-2 shrink-0 rounded-full", a.status === "busy" && "animate-pulse-dot")}
                  style={{ background: statusColor(a.status), color: statusColor(a.status) }}
                />
                <span className="font-mono text-[11px] text-ink sm:text-xs">{a.name}</span>
                <span className="font-mono text-[10px] text-ink-faint">· {a.status}</span>
              </li>
            ))}
            {agents.length > PHONE_CHIPS && (
              <li className="rounded-md border border-white/15 bg-[rgba(2,3,10,0.75)] px-2 py-1 font-mono text-[11px] text-ink-dim backdrop-blur-sm sm:hidden">
                +{agents.length - PHONE_CHIPS} more
              </li>
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
