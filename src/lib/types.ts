export type CardStatus = "ok" | "active" | "attention" | "alert" | "idle" | "done";

export interface Card {
  key: string;
  title: string;
  section: string;
  status: CardStatus | string;
  body: string | null;
  /** Free-form. Known fields: value (number), unit, delta, metric (slug for a sparkline), progress (0-1), items (string[]) */
  data: Record<string, unknown>;
  updated_by: string | null;
  updated_at: string;
}

export type ActivitySource = "duet" | "grok" | "elevenlabs" | "manual" | "claude-code" | string;
export type ActivityKind = "update" | "alert" | "done";

export interface Activity {
  id: string;
  created_at: string;
  source: ActivitySource;
  agent: string | null;
  kind: ActivityKind | string;
  title: string;
  body: string | null;
  link: string | null;
  card_key: string | null;
}

export interface MetricReading {
  id: string;
  metric: string;
  value: number;
  unit: string | null;
  recorded_at: string;
  source: string | null;
}

export type AgentStatus = "busy" | "idle" | "down";

/** Public view of an agent: never includes the token hash. */
export interface AgentPublic {
  name: string;
  status: AgentStatus | string;
  last_seen_at: string | null;
}

export interface Snapshot {
  cards: Card[];
  activity: Activity[];
  metrics: MetricReading[];
  agents: AgentPublic[];
  generated_at: string;
}

/** Tables an agent can be granted write access to. */
export type WritableTable = "cards" | "activity" | "metrics" | "agents";

export interface AgentRecord {
  id: string;
  name: string;
  can_write: WritableTable[];
  revoked_at: string | null;
}

/** One change pushed to the page, same shape as a Supabase broadcast_changes payload. */
export interface ChangeEvent {
  table: "cards" | "activity" | "metrics" | "agents";
  operation: "INSERT" | "UPDATE" | "DELETE";
  record: Record<string, unknown> | null;
  old_record: Record<string, unknown> | null;
}
