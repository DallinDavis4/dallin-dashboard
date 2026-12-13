"use client";

import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "@/lib/types";
import { describe, fetchTrading, isOpen, onAnnounce, onStage, previewOrder, stage } from "@/lib/trading-client";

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
type Update = { id: string; title: string; body: string | null; at: string };

const NOTICE_PREFIX = "[Automatic notice";
const ALERT_SOURCES = new Set(["build-crew"]);
const SEEN_KEY = "jarvis.alerts.seenUntil";
/** The call ends by itself after this much quiet from both sides. */
const IDLE_END_MS = 5000;

type Act = Snapshot["activity"][number];
const toUpdate = (a: Act): Update => ({ id: a.id, title: a.title, body: a.body, at: a.created_at });
/** A report posted twice (same title) is told once. */
const dedupe = (us: Update[]) => us.filter((u, i) => us.findIndex((v) => v.title === u.title) === i);
function markSeen(us: Update[]) {
  const latest = us.reduce((m, u) => (u.at > m ? u.at : m), localStorage.getItem(SEEN_KEY) ?? "");
  if (latest) localStorage.setItem(SEEN_KEY, latest);
}

function noticeFor(updates: Update[]): string {
  const lines = updates.map((u) => `${u.title}${u.body ? `: ${u.body}` : ""}`).join(" | ");
  return `${NOTICE_PREFIX} from the build crew, not said by Dallin] ${lines} -- Tell Dallin about this now, briefly, in plain speech. Start with the update itself, no greeting. If it needs something from him, say what.`;
}

/** Two soft tones, so an update is noticed without looking. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = "sine";
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // Audio can be blocked until the page has been tapped; the visual alert still shows.
  }
}

function markActive(ref: { current: number }) {
  ref.current = Date.now();
}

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
  const [pending, setPending] = useState<Update[]>([]);
  const pendingRef = useRef<Update[]>([]);
  const seenRef = useRef<Set<string> | null>(null);
  const lastActiveRef = useRef(0);
  const holdRef = useRef(false); // a confirm sheet is open: don't hang up while Dallin decides

  // Tools read the latest data through refs so a running call never sees stale state.
  const stateRef = useRef(state);
  const showRef = useRef(onShowSection);
  useEffect(() => {
    stateRef.current = state;
    showRef.current = onShowSection;
  });

  const conv = useConversation({
    onMessage: (m) => {
      markActive(lastActiveRef);
      const role = (m as { role?: string }).role === "user" || m.source === "user" ? "user" : "agent";
      if (!m.message?.trim() || m.message.startsWith(NOTICE_PREFIX)) return;
      setLines((prev) => [...prev.slice(-1), { role, text: m.message, id: m.event_id ?? Date.now() }]);
    },
    onError: (message) => setError(typeof message === "string" ? message : "Voice link error"),
    onConnect: () => {
      void act({ type: "status", status: "busy" });
      markActive(lastActiveRef);
      // Updates that arrived while Jarvis was idle: he opens with them.
      if (pendingRef.current.length) {
        const updates = pendingRef.current;
        setTimeout(() => {
          conv.sendUserMessage(noticeFor(updates));
          markSeen(updates);
          pendingRef.current = [];
          setPending([]);
        }, 2500);
      }
    },
    onDisconnect: () => {
      void act({ type: "status", status: "idle" });
      setLines([]);
    },
  });
  const { status, isSpeaking, isMuted, setMuted } = conv;
  const live = status === "connected";
  const busy = starting || status === "connecting";

  // Reports are tracked by time on this device, so ones that arrived while the app was closed
  // are still waiting when it opens.
  useEffect(() => {
    const isAlert = (a: Snapshot["activity"][number]) => ALERT_SOURCES.has(a.source);
    if (!seenRef.current) {
      seenRef.current = new Set(state.activity.map((a) => a.id));
      const since = localStorage.getItem(SEEN_KEY);
      if (!since) {
        localStorage.setItem(SEEN_KEY, new Date().toISOString());
        return;
      }
      const missed = state.activity.filter((a) => isAlert(a) && a.created_at > since).reverse();
      if (missed.length) {
        pendingRef.current = dedupe(missed.map(toUpdate));
        setPending(pendingRef.current);
      }
      return;
    }
    const fresh = state.activity.filter((a) => !seenRef.current!.has(a.id) && isAlert(a)).reverse();
    state.activity.forEach((a) => seenRef.current!.add(a.id));
    if (!fresh.length) return;
    const updates = fresh.map(toUpdate);
    chime();
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
      new Notification(`Build crew: ${updates[0].title}`, { body: updates[0].body ?? "", icon: "/icons/icon-192.png" });
    }
    if (status === "connected") {
      conv.sendUserMessage(noticeFor(updates));
      markSeen(updates);
    } else {
      pendingRef.current = dedupe([...pendingRef.current, ...updates]);
      setPending(pendingRef.current);
    }
  }, [state.activity, status, conv]);

  // What happened on the confirm sheet: Jarvis says it out loud if he's on.
  useEffect(
    () =>
      onAnnounce((text) => {
        holdRef.current = false;
        markActive(lastActiveRef);
        if (status === "connected") conv.sendUserMessage(`${NOTICE_PREFIX} from the trading screen, not said by Dallin] ${text} -- Tell Dallin in one short sentence.`);
      }),
    [status, conv],
  );

  useEffect(
    () =>
      onStage(() => {
        holdRef.current = true;
      }),
    [],
  );

  const clientTools = useMemo(
    () => ({
      get_dashboard: () => {
        markActive(lastActiveRef);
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
      ask_robby: async (p: Record<string, unknown>) => {
        markActive(lastActiveRef);
        const message = str(p.message);
        if (!message) return "Failed: no message to pass to Robby.";
        try {
          const res = await fetch("/api/robby/relay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message }),
          });
          const body = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
          if (res.ok && body.reply) return `Robby replied (read this back to Dallin, it is also in the trading chat): ${body.reply}`;
          return `Failed: ${body.error ?? res.status}`;
        } catch {
          return "Failed: Robby could not be reached.";
        }
      },
      get_trading: async () => {
        markActive(lastActiveRef);
        try {
          const t = await fetchTrading();
          if (!t.connected) return "Alpaca is not connected yet: the keys aren't in Vercel.";
          return JSON.stringify({
            mode: t.mode,
            market_open: t.clock.is_open,
            account: t.account,
            positions: t.positions,
            open_orders: t.orders.filter(isOpen),
            recent_orders: t.orders.slice(0, 5),
            max_order_usd: t.max_order_usd,
          });
        } catch (e) {
          return `Failed: ${e instanceof Error ? e.message : e}`;
        }
      },
      prepare_order: async (p: Record<string, unknown>) => {
        markActive(lastActiveRef);
        const shares = num(p.shares);
        const dollars = num(p.dollars);
        const limit = num(p.limit_price);
        const side = str(p.side)?.toLowerCase();
        if (side !== "buy" && side !== "sell") return "Failed: side must be buy or sell.";
        try {
          const preview = await previewOrder({
            symbol: (str(p.symbol) ?? "").toUpperCase(),
            side,
            ...(dollars !== undefined ? { notional: dollars } : { qty: shares }),
            type: limit !== undefined && dollars === undefined ? "limit" : "market",
            ...(limit !== undefined && dollars === undefined ? { limit_price: limit } : {}),
          });
          stage({ kind: "order", preview });
          return `On screen, waiting for Dallin to tap Confirm: ${describe(preview)}, about $${preview.estimated_usd.toFixed(2)}, ${preview.mode} account${preview.market_open ? "" : ", market closed so it would queue for the open"}. NOT sent yet.`;
        } catch (e) {
          return `Failed: ${e instanceof Error ? e.message : e}`;
        }
      },
      prepare_cancel: async (p: Record<string, unknown>) => {
        markActive(lastActiveRef);
        try {
          const t = await fetchTrading();
          if (!t.connected) return "Alpaca is not connected yet.";
          const sym = str(p.symbol)?.toUpperCase();
          const open = t.orders.filter((o) => isOpen(o) && (!sym || o.symbol === sym));
          if (!open.length) return sym ? `No open orders for ${sym}.` : "No open orders.";
          if (open.length > 1 && !sym) return `There are ${open.length} open orders: ${open.map((o) => `${o.side} ${o.symbol}`).join(", ")}. Which symbol?`;
          stage({ kind: "cancel", order: open[0], mode: t.mode });
          return `On screen, waiting for Dallin to tap Confirm: cancel the ${open[0].side} order on ${open[0].symbol}. NOT cancelled yet.`;
        } catch (e) {
          return `Failed: ${e instanceof Error ? e.message : e}`;
        }
      },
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
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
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
        // No spoken greeting: updates should lead straight with the update itself.
        overrides: { agent: { firstMessage: "" } },
        dynamicVariables: { local_time: `${now} (Mountain Time)` },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/Permission|NotAllowed/i.test(msg) ? "Microphone access was blocked. Allow it in the browser to talk." : msg);
    } finally {
      setStarting(false);
    }
  }, [conv, clientTools]);

  // Jarvis briefs Dallin himself: when a report is waiting and the dashboard is on screen, he starts
  // talking. Browsers allow sound only after a touch on the page, so on a fresh open the first tap
  // anywhere starts him; after that he starts on his own.
  const [visible, setVisible] = useState(true);
  const triedRef = useRef("");
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === "visible");
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    if (!pending.length || status !== "disconnected" || starting || !visible) return;
    const key = pending.map((u) => u.id).join();
    if (triedRef.current === key) return;
    const go = () => {
      triedRef.current = key;
      void start();
    };
    if (navigator.userActivation?.hasBeenActive) {
      go();
      return;
    }
    const onTouch = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.("[data-voice-dock]")) return; // the mic button starts it itself
      go();
    };
    window.addEventListener("pointerdown", onTouch, { once: true });
    return () => window.removeEventListener("pointerdown", onTouch);
  }, [pending, status, starting, visible, start]);

  // Drive the ring from live audio levels without re-rendering React.
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const tick = () => {
      const raw = isSpeaking ? conv.getOutputVolume() : conv.getInputVolume();
      if (isSpeaking || raw > 0.08) markActive(lastActiveRef);
      const level = Math.min(1, raw * 2.2);
      ringRef.current?.style.setProperty("--lvl", level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, isSpeaking, conv]);

  // The conversation is over when nobody has spoken for a while: end the call so he doesn't have to.
  useEffect(() => {
    if (!live) return;
    markActive(lastActiveRef);
    const id = setInterval(() => {
      if (holdRef.current) markActive(lastActiveRef);
      else if (Date.now() - lastActiveRef.current > IDLE_END_MS) conv.endSession();
    }, 1000);
    return () => clearInterval(id);
  }, [live, conv]);

  const waiting = !live && pending.length > 0;
  const label = busy
    ? "LINKING"
    : live
      ? isSpeaking
        ? "SPEAKING"
        : isMuted
          ? "MUTED"
          : "LISTENING"
      : waiting
        ? `${pending.length} UPDATE${pending.length > 1 ? "S" : ""} · TAP TO HEAR`
        : "JARVIS";
  const tone = live ? (isSpeaking ? "var(--color-cyan)" : "var(--color-violet)") : waiting ? "var(--color-amber)" : "var(--color-cyan)";

  return (
    <div data-voice-dock className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40 flex flex-col items-end gap-3 lg:bottom-6 lg:right-6">
      <AnimatePresence>
        {(error || (live && lines.length > 0) || waiting) && (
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
            ) : waiting ? (
              pending.slice(-2).map((u) => (
                <p key={u.id} className="text-sm text-ink">
                  <span className="label mr-2 !text-[9px] !text-amber">BUILD CREW</span>
                  {u.title}
                </p>
              ))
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
            className={`absolute inset-[7px] rounded-full border border-dashed ${busy || live ? "animate-[spin_9s_linear_infinite]" : waiting ? "animate-pulse" : ""}`}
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
