"use client";

import { useId } from "react";
import { TiltCard } from "./TiltCard";
import { cn } from "@/lib/utils";

/** 3D-shaded Among Us–style Robby, with a status badge that tilts on hover. */
export function RobbyFigure({
  dayPl,
  status,
  compact = false,
}: {
  dayPl: number | null;
  status: string;
  compact?: boolean;
}) {
  const mood = dayPl == null ? "flat" : dayPl > 0 ? "up" : dayPl < 0 ? "down" : "flat";
  const visor = mood === "up" ? "#7dffc3" : mood === "down" ? "#ff8aa0" : "#9be7ff";
  const body = mood === "down" ? "#c44b68" : "#3d7dff";
  const bodyDark = mood === "down" ? "#7a2438" : "#1d3f9a";
  const uid = useId().replace(/:/g, "");

  return (
    <div className={cn("flex items-center gap-3", compact && "gap-2")}>
      <div className="robby-stage relative grid place-items-center overflow-visible" style={{ width: compact ? 56 : 72, height: compact ? 72 : 84 }}>
        <div
          aria-hidden
          className="absolute bottom-0 h-2.5 w-10 rounded-full bg-black/50 blur-[3px]"
          style={{ transform: "translateZ(0)" }}
        />
        <svg
          viewBox="0 0 80 96"
          className="robby-float relative drop-shadow-[0_10px_12px_rgba(0,0,0,0.45)]"
          width={compact ? 48 : 64}
          height={compact ? 58 : 76}
          aria-hidden
        >
          <defs>
            <linearGradient id={`robby-body-${uid}`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
              <stop offset="38%" stopColor={body} />
              <stop offset="100%" stopColor={bodyDark} />
            </linearGradient>
            <linearGradient id={`robby-visor-${uid}`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="28%" stopColor={visor} />
              <stop offset="100%" stopColor="#16324a" />
            </linearGradient>
            <radialGradient id={`robby-shine-${uid}`} cx="32%" cy="28%" r="40%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="40" cy="90" rx="16" ry="3.2" fill="rgba(0,0,0,0.35)" />
          <rect x="18" y="34" width="12" height="28" rx="6" fill={bodyDark} />
          <path
            d="M28 18c0-8 6-14 14-14h2c10 0 18 8 18 20v34c0 10-7 18-16 18h-8c-9 0-16-8-16-18V38c0-8 2-14 6-20z"
            fill={`url(#robby-body-${uid})`}
          />
          <path d="M30 70h8v12c0 3-2 5-4 5s-4-2-4-5V70zm16 0h8v12c0 3-2 5-4 5s-4-2-4-5V70z" fill={bodyDark} />
          <ellipse cx="46" cy="36" rx="16" ry="11" fill={`url(#robby-visor-${uid})`} />
          <ellipse cx="40" cy="32" rx="8" ry="4.5" fill={`url(#robby-shine-${uid})`} />
          <path d="M34 36c4 3 12 3 16 0" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.2" />
        </svg>
      </div>
      <TiltCard className="!rounded-full px-3 py-1.5" glow={mood}>
        <div className="relative z-10 flex items-center gap-2">
          <span
            className={cn("size-2 rounded-full", mood === "up" ? "bg-green" : mood === "down" ? "bg-red" : "bg-cyan")}
            style={{ boxShadow: mood === "up" ? "0 0 10px #2bff88" : mood === "down" ? "0 0 10px #ff4d6d" : "0 0 10px #3cf2ff" }}
          />
          <span className="font-display text-[10px] tracking-[0.18em] text-ink uppercase">Robby</span>
          <span className="text-[11px] text-ink-dim">{status}</span>
        </div>
      </TiltCard>
    </div>
  );
}
