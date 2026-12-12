"use client";
import { useSyncExternalStore } from "react";

// One shared 1-second clock for every component that shows a time.
let current = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    current = Date.now();
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Current time, ticking every second. Null during server render to avoid hydration mismatches. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
