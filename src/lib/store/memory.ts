import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { Activity, AgentRecord, AgentStatus, Card, ChangeEvent, MetricReading, Snapshot } from "@/lib/types";
import { seed } from "./seed";
import type { Store } from "./index";

/**
 * Local demo store: lives in memory, resets on restart. Only reachable when
 * Supabase isn't configured and NODE_ENV isn't production (see env.ts).
 */

/** Fixed tokens for local testing only. */
export const DEMO_TOKENS = {
  "dev-token-duet-local": { name: "duet", can_write: ["cards", "activity", "metrics", "agents"] },
  "dev-token-grok-local": { name: "grok-news", can_write: ["activity", "metrics", "agents"] },
  "dev-token-voice-local": { name: "voice", can_write: [] },
} as const;

interface DemoAgent extends AgentRecord {
  token_hash: string;
  status: string;
  last_seen_at: string | null;
}

interface State {
  cards: Map<string, Card>;
  activity: Activity[];
  metrics: MetricReading[];
  agents: DemoAgent[];
  events: EventEmitter;
}

const g = globalThis as unknown as { __dashboardDemo?: State };

function sha256(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

function state(): State {
  if (!g.__dashboardDemo) {
    const s = seed();
    const events = new EventEmitter();
    events.setMaxListeners(100);
    g.__dashboardDemo = {
      cards: new Map(s.cards.map((c) => [c.key, c])),
      activity: s.activity,
      metrics: s.metrics,
      agents: Object.entries(DEMO_TOKENS).map(([token, a], i) => ({
        id: `demo-agent-${i}`,
        name: a.name,
        can_write: [...a.can_write],
        revoked_at: null,
        token_hash: sha256(token),
        status: s.agentStatus[a.name] ?? "idle",
        last_seen_at: new Date(Date.now() - (i + 1) * 90_000).toISOString(),
      })),
      events,
    };
  }
  return g.__dashboardDemo;
}

export function demoEvents(): EventEmitter {
  return state().events;
}

function emit(e: ChangeEvent) {
  state().events.emit("change", e);
}

function publicAgent(a: DemoAgent) {
  return { name: a.name, status: a.status, last_seen_at: a.last_seen_at };
}

export const memoryStore: Store = {
  async getSnapshot({ activityLimit = 20, metricsLimit = 500 } = {}) {
    const s = state();
    return {
      cards: [...s.cards.values()].sort((a, b) => a.section.localeCompare(b.section) || a.title.localeCompare(b.title)),
      activity: s.activity.slice(0, activityLimit),
      metrics: s.metrics.slice(-metricsLimit),
      agents: s.agents.filter((a) => !a.revoked_at).map(publicAgent),
      generated_at: new Date().toISOString(),
    } satisfies Snapshot;
  },

  async upsertCard(input, agent) {
    const s = state();
    const prev = s.cards.get(input.key) ?? null;
    const card: Card = {
      key: input.key,
      title: input.title ?? prev?.title ?? input.key,
      section: input.section ?? prev?.section ?? "General",
      status: input.status ?? prev?.status ?? "ok",
      body: input.body !== undefined ? input.body : (prev?.body ?? null),
      data: { ...(prev?.data ?? {}), ...(input.data ?? {}) },
      updated_by: agent,
      updated_at: new Date().toISOString(),
    };
    s.cards.set(card.key, card);
    emit({ table: "cards", operation: prev ? "UPDATE" : "INSERT", record: { ...card }, old_record: prev ? { ...prev } : null });
    return card;
  },

  async deleteCard(key) {
    const s = state();
    const prev = s.cards.get(key);
    if (!prev) return;
    s.cards.delete(key);
    emit({ table: "cards", operation: "DELETE", record: null, old_record: { ...prev } });
  },

  async postActivity(input, agent) {
    const s = state();
    const item: Activity = {
      id: randomUUID(),
      created_at: new Date().toISOString(),
      source: input.source,
      agent,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      link: input.link ?? null,
      card_key: input.card_key ?? null,
    };
    s.activity.unshift(item);
    s.activity.length = Math.min(s.activity.length, 200);
    emit({ table: "activity", operation: "INSERT", record: { ...item }, old_record: null });
    return item;
  },

  async recordMetric(input) {
    const s = state();
    const m: MetricReading = {
      id: randomUUID(),
      metric: input.metric,
      value: input.value,
      unit: input.unit ?? null,
      recorded_at: new Date().toISOString(),
      source: input.source ?? null,
    };
    s.metrics.push(m);
    if (s.metrics.length > 2000) s.metrics.shift();
    emit({ table: "metrics", operation: "INSERT", record: { ...m }, old_record: null });
    return m;
  },

  async setAgentStatus(agent, status: AgentStatus) {
    const a = state().agents.find((x) => x.name === agent);
    if (!a) return;
    const old = publicAgent(a);
    a.status = status;
    a.last_seen_at = new Date().toISOString();
    emit({ table: "agents", operation: "UPDATE", record: publicAgent(a), old_record: old });
  },

  async findAgentByTokenHash(tokenHash) {
    const a = state().agents.find((x) => x.token_hash === tokenHash);
    return a ? { id: a.id, name: a.name, can_write: a.can_write, revoked_at: a.revoked_at } : null;
  },

  async touchAgent(agentId) {
    const a = state().agents.find((x) => x.id === agentId);
    if (!a) return;
    a.last_seen_at = new Date().toISOString();
    emit({ table: "agents", operation: "UPDATE", record: publicAgent(a), old_record: null });
  },
};
