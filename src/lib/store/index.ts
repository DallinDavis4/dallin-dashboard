import "server-only";
import { assertConfigured, hasSupabase } from "@/lib/env";
import type { Activity, AgentRecord, AgentStatus, Card, MetricReading, Snapshot } from "@/lib/types";
import { memoryStore } from "./memory";
import { supabaseStore } from "./supabase";

export interface UpsertCardInput {
  key: string;
  title?: string;
  section?: string;
  status?: string;
  body?: string | null;
  data?: Record<string, unknown>;
}

export interface PostActivityInput {
  source: string;
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
  card_key?: string | null;
}

export interface RecordMetricInput {
  metric: string;
  value: number;
  unit?: string | null;
  source?: string | null;
}

/** Everything the server does to data. Agent endpoints call these after their own permission check. */
export interface Store {
  getSnapshot(opts?: { activityLimit?: number; metricsLimit?: number }): Promise<Snapshot>;
  upsertCard(input: UpsertCardInput, agent: string): Promise<Card>;
  deleteCard(key: string): Promise<void>;
  postActivity(input: PostActivityInput, agent: string): Promise<Activity>;
  recordMetric(input: RecordMetricInput): Promise<MetricReading>;
  setAgentStatus(agent: string, status: AgentStatus): Promise<void>;
  /** Looks up an agent by the SHA-256 hex of its token. */
  findAgentByTokenHash(tokenHash: string): Promise<AgentRecord | null>;
  touchAgent(agentId: string): Promise<void>;
}

export function getStore(): Store {
  assertConfigured();
  return hasSupabase ? supabaseStore : memoryStore;
}
