import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isFresh, utcDay } from "./keys";
import { AV_DAILY_LIMIT, AV_MIN_GAP_MS, AvUnavailable, type AvFn, type AvStore, type Reserve, type StaleReason } from "./types";

function db() {
  return supabaseAdmin();
}

function missing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST202" || /alpha_vantage|schema cache|could not find the function/i.test(error.message ?? "");
}

function fail(error: { code?: string; message?: string }): never {
  console.error("[alphavantage] store", error.code ?? "error");
  if (missing(error)) throw new AvUnavailable();
  throw new Error("alpha vantage store failed");
}

function asReserve(data: unknown): Reserve {
  const row = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean; reason?: string; used?: number; wait_ms?: number };
  const used = Number(row?.used ?? 0);
  if (row?.ok === true) return { ok: true, used };
  const reason = row?.reason === "pace" || row?.reason === "cooldown" || row?.reason === "daily" ? row.reason : "daily";
  return { ok: false, reason, used, waitMs: Number(row?.wait_ms ?? 0) };
}

type CacheRecord = {
  fn: AvFn;
  payload: Record<string, unknown>;
  fetched_at: string;
  retry_after: string | null;
  note: StaleReason | null;
};

export const supabaseAvStore: AvStore = {
  async get(key) {
    const { data, error } = await db().from("alpha_vantage_cache").select("fn, payload, fetched_at, retry_after, note").eq("cache_key", key).maybeSingle();
    if (error) fail(error);
    if (!data) return null;
    const row = data as CacheRecord;
    return {
      fn: row.fn,
      payload: row.payload,
      fetchedAt: Date.parse(row.fetched_at),
      retryAfter: row.retry_after ? Date.parse(row.retry_after) : null,
      note: row.note,
    };
  },
  async put(row) {
    const { error } = await db()
      .from("alpha_vantage_cache")
      .upsert(
        {
          cache_key: row.key,
          fn: row.fn,
          params: row.params,
          payload: row.payload,
          fetched_at: new Date(row.fetchedAt).toISOString(),
          retry_after: row.retryAfter == null ? null : new Date(row.retryAfter).toISOString(),
          note: row.note,
        } as never,
        { onConflict: "cache_key" },
      );
    if (error) fail(error);
  },
  async markRetry(key, retryAfter, note) {
    const { error } = await db()
      .from("alpha_vantage_cache")
      .update({ retry_after: new Date(retryAfter).toISOString(), note } as never)
      .eq("cache_key", key);
    if (error) fail(error);
  },
  async reserve() {
    const { data, error } = await db().rpc("alpha_vantage_reserve", { p_limit: AV_DAILY_LIMIT, p_gap_ms: AV_MIN_GAP_MS } as never);
    if (error) fail(error);
    return asReserve(data);
  },
  async cooldown(untilMs) {
    const day = utcDay(Date.now());
    const { error } = await db()
      .from("alpha_vantage_usage")
      .update({ cooldown_until: new Date(untilMs).toISOString(), updated_at: new Date().toISOString() } as never)
      .eq("day", day);
    if (error) fail(error);
  },
  async usage(now) {
    const day = utcDay(now);
    const { data, error } = await db().from("alpha_vantage_usage").select("requests, cooldown_until").eq("day", day).maybeSingle();
    if (error) fail(error);
    const row = data as { requests?: number; cooldown_until?: string | null } | null;
    const until = row?.cooldown_until ? Date.parse(row.cooldown_until) : 0;
    return { day, used: Number(row?.requests ?? 0), cooldownUntil: until > now ? new Date(until).toISOString() : null };
  },
  async stats(now) {
    const { data, error } = await db().from("alpha_vantage_cache").select("fn, payload, fetched_at");
    if (error) fail(error);
    const rows = (data ?? []) as { fn: AvFn; payload: Record<string, unknown> | null; fetched_at: string }[];
    let fresh = 0;
    let stale = 0;
    for (const row of rows) {
      const payload = row.payload ?? {};
      if (payload.error == null && isFresh(row.fn, Date.parse(row.fetched_at), now)) fresh += 1;
      else stale += 1;
    }
    return { entries: rows.length, fresh, stale };
  },
};
