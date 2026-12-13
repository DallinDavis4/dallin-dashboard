import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Activity, AgentPublic, AgentRecord, Card, MetricReading, Snapshot } from "@/lib/types";
import type { Store } from "./index";

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`${what}: ${error?.message ?? "unknown error"}`);
}

type Db = ReturnType<typeof supabaseAdmin>;

/**
 * Reads a snapshot with whichever client is passed: the service-role client
 * for agents, or the signed-in user's client for the page (RLS applies).
 */
export async function snapshotFrom(db: Db, { activityLimit = 20, metricsLimit = 500 } = {}): Promise<Snapshot> {
    const [cards, activity, metrics, agents] = await Promise.all([
      db.from("cards").select("*").order("section").order("title"),
      db.from("activity").select("*").order("created_at", { ascending: false }).limit(activityLimit),
      db.from("metrics").select("*").order("recorded_at", { ascending: false }).limit(metricsLimit),
      db.from("agents").select("name,status,last_seen_at").is("revoked_at", null).order("name"),
    ]);
    if (cards.error) fail("cards", cards.error);
    if (activity.error) fail("activity", activity.error);
    if (metrics.error) fail("metrics", metrics.error);
    if (agents.error) fail("agents", agents.error);
    return {
      cards: cards.data as Card[],
      activity: activity.data as Activity[],
      metrics: (metrics.data as MetricReading[]).reverse(),
      agents: agents.data as AgentPublic[],
      generated_at: new Date().toISOString(),
    };
}

export const supabaseStore: Store = {
  getSnapshot(opts) {
    return snapshotFrom(supabaseAdmin(), opts);
  },

  async upsertCard(input, agent) {
    const db = supabaseAdmin();
    const existing = await db.from("cards").select("*").eq("key", input.key).maybeSingle();
    if (existing.error) fail("read card", existing.error);
    const prev = existing.data as Card | null;
    const row = {
      key: input.key,
      title: input.title ?? prev?.title ?? input.key,
      section: input.section ?? prev?.section ?? "General",
      status: input.status ?? prev?.status ?? "ok",
      body: input.body !== undefined ? input.body : (prev?.body ?? null),
      // Merge data so an agent can update one field without wiping the others.
      data: { ...(prev?.data ?? {}), ...(input.data ?? {}) },
      updated_by: agent,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await db.from("cards").upsert(row as never, { onConflict: "key" }).select().single();
    if (error) fail("upsert card", error);
    return data as Card;
  },

  async deleteCard(key) {
    const { error } = await supabaseAdmin().from("cards").delete().eq("key", key);
    if (error) fail("delete card", error);
  },

  async postActivity(input, agent) {
    const { data, error } = await supabaseAdmin()
      .from("activity")
      .insert({ ...input, agent } as never)
      .select()
      .single();
    if (error) fail("post activity", error);
    return data as Activity;
  },

  async recordMetric(input) {
    const { data, error } = await supabaseAdmin().from("metrics").insert(input as never).select().single();
    if (error) fail("record metric", error);
    return data as MetricReading;
  },

  async setAgentStatus(agent, status) {
    const { error } = await supabaseAdmin()
      .from("agents")
      .update({ status, last_seen_at: new Date().toISOString() } as never)
      .eq("name", agent);
    if (error) fail("set agent status", error);
  },

  async findAgentByTokenHash(tokenHash) {
    const { data, error } = await supabaseAdmin()
      .from("agents")
      .select("id,name,can_write,revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (error) fail("find agent", error);
    return (data as AgentRecord | null) ?? null;
  },

  async touchAgent(agentId) {
    await supabaseAdmin()
      .from("agents")
      .update({ last_seen_at: new Date().toISOString() } as never)
      .eq("id", agentId);
  },
};
