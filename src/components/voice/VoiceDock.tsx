"use client";

import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "@/lib/types";

/**
 * Voice link to the ElevenLabs agent ("Jarvis").
 * The agent's tools run here, in the signed-in tab: reads come from the live
 * snapshot already on screen, writes go to /api/voice/action with the owner's
 * session. ElevenLabs never holds a key to the dashboard.
 */
export function VoiceDock(props: { state: Snapshot; onShowSection: (section: string | null) => void }) {
  return (
    <ConversationProvider>
      <VoiceInner {...props} />
    </ConversationProvider>
  );
}

type Line = { role: "user" | "agent"; text: string; id: number };

async function act(body: Record<string, unknown>): Promise<string> {
  try {
    const res = await fetch("/api/voice/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const err = (await res.json().catch(() => ({}))) as { message?: string; error?: string; issues?: string[] };
    if (res.ok) return err.message ?? "Done. The dashboard has updated.";
    return `Failed: ${err.error ?? res.status}${err.issues ? ` (${err.issues.join("; ")})` : ""}`;
  } catch {
    return "Failed: the dashboard could not be reached.";
  }
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}
function num(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function VoiceInner({ state, onShowSection }: { state: Snapshot; onShowSection: (section: string | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const ringRef = useRef<HTMLDivElement>(null);

  // Tools read the latest data through refs so a running call never sees stale state.
  const stateRef = useRef(state);
  const showRef = useRef(onShowSection);
  useEffect(() => {
    stateRef.current = state;
    showRef.current = onShowSection;
  });

  const conv = useConversation({
    onMessage: (m) => {
      const role = (m as { role?: string }).role === "user" || m.source === "user" ? "user" : "agent";
      if (!m.message?.trim()) return;
      setLines((prev) => [...prev.slice(-1), { role, text: m.message, id: m.event_id ?? Date.now() }]);
    },
    onError: (message) => setError(typeof message === "string" ? message : "Voice link error"),
    onConnect: () => {
      void act({ type: "status", status: "busy" });
    },
    onDisconnect: () => {
      void act({ type: "status", status: "idle" });
      setLines([]);
    },
  });
  const { status, isSpeaking, isMuted, setMuted } = conv;
  const live = status === "connected";
  const busy = starting || status === "connecting";

  const clientTools = useMemo(
    () => ({
      get_dashboard: () => {
        const s = stateRef.current;
        return JSON.stringify({
          cards: s.cards.map((c) => ({
            key: c.key,
            title: c.title,
            section: c.section,
            status: c.status,
            body: c.body,
            data: c.data,
            updated_by: c.updated_by,
            updated_at: c.updated_at,
          })),
          recent_activity: s.activity.slice(0, 12).map((a) => ({
            title: a.title,
            body: a.body,
            kind: a.kind,
            source: a.source,
            at: a.created_at,
          })),
          agents: s.agents.map((a) => ({ name: a.name, status: a.status, last_seen_at: a.last_seen_at })),
        });
      },
      upsert_card: (p: Record<string, unknown>) => {
        const data: Record<string, unknown> = {};
        const value = num(p.value);
        const progress = num(p.progress);
        if (value !== undefined) data.value = value;
        if (str(p.unit)) data.unit = str(p.unit);
        if (progress !== undefined) data.progress = Math.min(1, Math.max(0, progress > 1 ? progress / 100 : progress));
        if (Array.isArray(p.items)) data.items = p.items.filter((i) => typeof i === "string").slice(0, 20);
        return act({
          type: "card",
          key: str(p.key),
          title: str(p.title),
          section: str(p.section),
          status: str(p.status),
          body: typeof p.body === "string" ? p.body : undefined,
          ...(Object.keys(data).length ? { data } : {}),
        });
      },
      post_activity: (p: Record<string, unknown>) =>
        act({ type: "activity", title: str(p.title), body: str(p.body) ?? null, kind: str(p.kind) ?? "update", card_key: str(p.card_key) ?? null }),
      record_metric: (p: Record<string, unknown>) =>
        act({ type: "metric", metric: str(p.metric), value: num(p.value), unit: str(p.unit) ?? null }),
      send_to_build_crew: (p: Record<string, unknown>) =>
        act({ type: "build_request", title: str(p.title), details: str(p.details) }),
      ship_build: (p: Record<string, unknown>) => act({ type: "ship_build", issue: num(p.build_number) }),
      show_section: (p: Record<string, unknown>) => {
        const wanted = str(p.section);
        if (!wanted || /^all$/i.test(wanted)) {
          showRef.current(null);
          return "Showing all sections.";
        }
        const match = [...new Set(stateRef.current.cards.map((c) => c.section))].find((s) => s.toLowerCase() === wanted.toLowerCase());
        if (!match) return `No section called "${wanted}". Sections: ${[...new Set(stateRef.current.cards.map((c) => c.section))].join(", ")}.`;
        showRef.current(match);
        return `Showing ${match}.`;
      },
    }),
    [],
  );

  const start = useCallback(async () => {
    setError(null);
    setStarting(true);
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => s.getTracks().forEach((t) => t.stop()));
      const res = await fetch("/api/voice/session", { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !body.token) throw new Error(body.error ?? `Could not start voice (${res.status}).`);
      const now = new Date().toLocaleString("en-US", { timeZone: "America/Denver", dateStyle: "full", timeStyle: "short" });
      conv.startSession({
        conversationToken: body.token,
        connectionType: "webrtc",
        clientTools,
        dynamicVariables: { local_time: `${now} (Mountain Time)` },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/Permission|NotAllowed/i.test(msg) ? "Microphone access was blocked. Allow it in the browser to talk." : msg);
    } finally {
      setStarting(false);
    }
  }, [conv, clientTools]);

  // Drive the ring from live audio levels without re-rendering React.
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const tick = () => {
      const level = Math.min(1, (isSpeaking ? conv.getOutputVolume() : conv.getInputVolume()) * 2.2);
      ringRef.current?.style.setProperty("--lvl", level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, isSpeaking, conv]);

  const label = busy ? "LINKING" : live ? (isSpeaking ? "SPEAKING" : isMuted ? "MUTED" : "LISTENING") : "JARVIS";
  const tone = live ? (isSpeaking ? "var(--color-cyan)" : "var(--color-violet)") : "var(--color-cyan)";

  return (
    <div className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40 flex flex-col items-end gap-3 lg:bottom-6 lg:right-6">
      <AnimatePresence>
        {(error || (live && lines.length > 0)) && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="glass hud pointer-events-auto w-[min(360px,calc(100vw-2rem))] space-y-2 !bg-[#070b16]/95 px-4 py-3 shadow-[0_0_40px_-10px_rgba(60,242,255,0.35)]"
            role="log"
            aria-live="polite"
          >
            {error ? (
              <p className="text-sm text-red">{error}</p>
            ) : (
              lines.map((l) => (
                <p key={l.id} className={l.role === "agent" ? "text-sm text-ink" : "text-sm text-ink-faint"}>
                  <span className="label mr-2 !text-[9px]">{l.role === "agent" ? "JARVIS" : "YOU"}</span>
                  {l.text}
                </p>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="pointer-events-auto flex items-center gap-2">
        {live && (
          <>
            <button
              type="button"
              onClick={() => setMuted(!isMuted)}
              className="glass grid size-10 place-items-center rounded-full text-ink-faint transition hover:text-ink"
              aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
            >
              {isMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => conv.endSession()}
              className="glass grid size-10 place-items-center rounded-full text-red transition hover:brightness-125"
              aria-label="End voice session"
            >
              <PhoneOff className="size-4" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => (live ? conv.endSession() : void start())}
          disabled={busy}
          aria-label={live ? "End voice session with Jarvis" : "Talk to Jarvis"}
          className="group relative grid size-16 place-items-center rounded-full disabled:cursor-wait"
          style={{ color: tone }}
        >
          <div
            ref={ringRef}
            aria-hidden
            className="absolute inset-0 rounded-full border transition-[border-color]"
            style={{
              borderColor: tone,
              boxShadow: `0 0 calc(12px + var(--lvl, 0) * 34px) ${tone}`,
              transform: "scale(calc(1 + var(--lvl, 0) * 0.22))",
              opacity: live ? 1 : 0.6,
            }}
          />
          <div
            aria-hidden
            className={`absolute inset-[7px] rounded-full border border-dashed ${busy || live ? "animate-[spin_9s_linear_infinite]" : ""}`}
            style={{ borderColor: tone, opacity: 0.45 }}
          />
          <div
            aria-hidden
            className="absolute inset-[16px] rounded-full bg-[radial-gradient(circle,rgba(60,242,255,0.55),rgba(60,242,255,0.08)_70%)] transition group-hover:brightness-125"
          />
          <Mic className="relative size-5" strokeWidth={1.75} />
        </button>
      </div>
      <span className="label pointer-events-none !text-[9px] !tracking-[0.3em]" style={{ color: tone }}>
        {label}
      </span>
    </div>
  );
}
