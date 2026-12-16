import { isFresh, utcDay } from "./keys";
import { AV_DAILY_LIMIT, AV_MIN_GAP_MS, type AvStore, type CacheRow } from "./types";

interface MemoryRow extends CacheRow {
  key: string;
  params: Record<string, string>;
}

/**
 * Demo-mode cache. Production uses the Supabase store so the daily counter
 * survives across serverless instances. Tests construct their own store.
 */
export function createMemoryStore(opts?: { limit?: number; gapMs?: number }): AvStore {
  const limit = opts?.limit ?? AV_DAILY_LIMIT;
  const gapMs = opts?.gapMs ?? AV_MIN_GAP_MS;
  const rows = new Map<string, MemoryRow>();
  let day = "";
  let used = 0;
  let last: number | null = null;
  let cooldownUntil = 0;

  function roll(now: number) {
    const next = utcDay(now);
    if (next === day) return;
    day = next;
    used = 0;
    last = null;
    cooldownUntil = 0;
  }

  return {
    async get(key) {
      const row = rows.get(key);
      if (!row) return null;
      return { fn: row.fn, payload: row.payload, fetchedAt: row.fetchedAt, retryAfter: row.retryAfter, note: row.note };
    },
    async put(row) {
      rows.set(row.key, { ...row, fn: row.fn });
    },
    async markRetry(key, retryAfter, note) {
      const row = rows.get(key);
      if (!row) return;
      row.retryAfter = retryAfter;
      row.note = note;
    },
    async reserve(now) {
      roll(now);
      if (used >= limit) return { ok: false, reason: "daily", used, waitMs: 0 };
      if (cooldownUntil > now) return { ok: false, reason: "cooldown", used, waitMs: cooldownUntil - now };
      if (last != null && now - last < gapMs) return { ok: false, reason: "pace", used, waitMs: gapMs - (now - last) };
      used += 1;
      last = now;
      return { ok: true, used };
    },
    async cooldown(untilMs) {
      cooldownUntil = Math.max(cooldownUntil, untilMs);
    },
    async usage(now) {
      roll(now);
      return { day, used, cooldownUntil: cooldownUntil > now ? new Date(cooldownUntil).toISOString() : null };
    },
    async stats(now) {
      let fresh = 0;
      let stale = 0;
      for (const row of rows.values()) {
        if (row.payload.error == null && isFresh(row.fn, row.fetchedAt, now)) fresh += 1;
        else stale += 1;
      }
      return { entries: rows.size, fresh, stale };
    },
  };
}
