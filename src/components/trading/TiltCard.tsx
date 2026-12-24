"use client";

import { useReducedMotion } from "motion/react";
import { useRef, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Pointer-reactive 3D tilt with a specular sheen. Mouse only; skipped when motion is reduced. */
export function TiltCard({
  children,
  className,
  glow = "flat",
}: {
  children: ReactNode;
  className?: string;
  glow?: "up" | "down" | "flat";
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    if (reduce || event.pointerType !== "mouse") return;
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    el.style.setProperty("--rx", `${(0.5 - y) * 6.5}deg`);
    el.style.setProperty("--ry", `${(x - 0.5) * 8}deg`);
    el.style.setProperty("--mx", `${x * 100}%`);
    el.style.setProperty("--my", `${y * 100}%`);
  };

  const reset = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };

  return (
    <div className="tilt-scene max-w-full overflow-x-clip">
      <div
        ref={ref}
        onPointerMove={onMove}
        onPointerLeave={reset}
        className={cn("tilt-card glass hud max-w-full", glow === "up" && "tilt-glow-up", glow === "down" && "tilt-glow-down", className)}
      >
        {children}
      </div>
    </div>
  );
}
