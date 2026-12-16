"use client";
import { useSyncExternalStore } from "react";

/** What the Jarvis voice dock is doing, shared so other panels can show it and start or end a call. */
export type JarvisView = { label: string; tone: string; busy: boolean; live: boolean };

const IDLE: JarvisView = { label: "JARVIS", tone: "var(--color-cyan)", busy: false, live: false };
let view: JarvisView = IDLE;
let toggle: (() => void) | null = null;
const listeners = new Set<() => void>();

export function publishJarvis(next: JarvisView, onToggle: () => void) {
  toggle = onToggle;
  if (next.label === view.label && next.tone === view.tone && next.busy === view.busy && next.live === view.live) return;
  view = next;
  listeners.forEach((l) => l());
}

export function clearJarvis() {
  toggle = null;
  view = IDLE;
  listeners.forEach((l) => l());
}

/** Same as tapping the Jarvis button: starts a call, or ends the one in progress. Only call from a tap. */
export function toggleJarvis() {
  toggle?.();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useJarvis(): JarvisView {
  return useSyncExternalStore(subscribe, () => view, () => IDLE);
}
