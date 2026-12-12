"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Activity, AgentPublic, Card, ChangeEvent, MetricReading, Snapshot } from "@/lib/types";

export type LinkState = "connecting" | "live" | "offline";

type Action = { type: "snapshot"; snapshot: Snapshot } | { type: "change"; event: ChangeEvent };

const MAX_FEED = 60;
const MAX_METRICS = 1500;

function reducer(state: Snapshot, action: Action): Snapshot {
  if (action.type === "snapshot") return action.snapshot;
  const { table, operation, record, old_record } = action.event;
  const now = new Date().toISOString();

  switch (table) {
    case "cards": {
      if (operation === "DELETE") {
        const key = (old_record as Card | null)?.key;
        return { ...state, cards: state.cards.filter((c) => c.key !== key), generated_at: now };
      }
      const card = record as unknown as Card;
      const exists = state.cards.some((c) => c.key === card.key);
      return {
        ...state,
        cards: exists ? state.cards.map((c) => (c.key === card.key ? card : c)) : [...state.cards, card],
        generated_at: now,
      };
    }
    case "activity": {
      if (operation === "DELETE") {
        const id = (old_record as Activity | null)?.id;
        return { ...state, activity: state.activity.filter((a) => a.id !== id), generated_at: now };
      }
      const item = record as unknown as Activity;
      const rest = state.activity.filter((a) => a.id !== item.id);
      return { ...state, activity: [item, ...rest].slice(0, MAX_FEED), generated_at: now };
    }
    case "metrics": {
      if (operation !== "INSERT") return state;
      return { ...state, metrics: [...state.metrics, record as unknown as MetricReading].slice(-MAX_METRICS), generated_at: now };
    }
    case "agents": {
      if (operation === "DELETE") {
        const name = (old_record as AgentPublic | null)?.name;
        return { ...state, agents: state.agents.filter((a) => a.name !== name), generated_at: now };
      }
      const a = record as unknown as AgentPublic & { revoked_at?: string | null };
      const others = state.agents.filter((x) => x.name !== a.name);
      if (a.revoked_at) return { ...state, agents: others, generated_at: now };
      const merged = { name: a.name, status: a.status, last_seen_at: a.last_seen_at };
      return { ...state, agents: [...others, merged].sort((x, y) => x.name.localeCompare(y.name)), generated_at: now };
    }
  }
  return state;
}

/**
 * Holds the dashboard state: starts from the server snapshot, then applies live
 * changes from Supabase Realtime (private broadcast channel) or, in demo mode,
 * from a local SSE stream. Resyncs the full snapshot after any reconnect.
 */
export function useLiveDashboard(initial: Snapshot, mode: "demo" | "supabase") {
  const [state, dispatch] = useReducer(reducer, initial);
  const [link, setLink] = useState<LinkState>("connecting");
  const [lastSync, setLastSync] = useState<string>(initial.generated_at);
  const [changed, setChanged] = useState<{ cards: Set<string>; activity: Set<string> }>({ cards: new Set(), activity: new Set() });
  const wasOffline = useRef(false);

  const resync = useCallback(async () => {
    try {
      const res = await fetch("/api/snapshot", { cache: "no-store" });
      if (res.ok) {
        dispatch({ type: "snapshot", snapshot: await res.json() });
        setLastSync(new Date().toISOString());
      }
    } catch {}
  }, []);

  const onChange = useCallback((event: ChangeEvent) => {
    dispatch({ type: "change", event });
    setLastSync(new Date().toISOString());
    const id =
      event.table === "cards"
        ? (event.record as Card | null)?.key
        : event.table === "activity"
          ? (event.record as Activity | null)?.id
          : undefined;
    if (!id || (event.table !== "cards" && event.table !== "activity")) return;
    const bucket = event.table;
    setChanged((c) => ({ ...c, [bucket]: new Set(c[bucket]).add(id) }));
    setTimeout(() => {
      setChanged((c) => {
        const next = new Set(c[bucket]);
        next.delete(id);
        return { ...c, [bucket]: next };
      });
    }, 2600);
  }, []);

  const markLink = useCallback(
    (s: LinkState) => {
      setLink(s);
      if (s === "offline") wasOffline.current = true;
      if (s === "live" && wasOffline.current) {
        wasOffline.current = false;
        resync();
      }
    },
    [resync],
  );

  useEffect(() => {
    if (mode === "demo") {
      const es = new EventSource("/api/demo/stream");
      es.onopen = () => markLink("live");
      es.onerror = () => markLink("offline");
      es.onmessage = (m) => onChange(JSON.parse(m.data) as ChangeEvent);
      return () => es.close();
    }

    const supabase = createClient();
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase
        .channel("dashboard", { config: { private: true } })
        .on("broadcast", { event: "change" }, ({ payload }) => onChange(payload as ChangeEvent))
        .subscribe((status) => {
          if (status === "SUBSCRIBED") markLink("live");
          else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") markLink("offline");
        });
    })();
    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [mode, onChange, markLink]);

  // Catch up after the tab was hidden for a while (laptop sleep etc).
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60_000) resync();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [resync]);

  return { state, link, lastSync, changed };
}
