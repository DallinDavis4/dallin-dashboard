"use client";

import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** Rolling tabular digits for money that loads or refreshes. */
export function Odometer({ text, className }: { text: string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <span className={cn("odo max-w-full overflow-hidden", className)} aria-label={text}>
      {text.split("").map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={`${i}-${text.length}`} className="odo-digit" aria-hidden>
            <span style={{ transform: reduce ? undefined : `translateY(-${Number(ch)}em)` }}>
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={`${i}-${ch}`} aria-hidden>
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
