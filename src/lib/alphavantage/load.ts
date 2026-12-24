import { avCacheKey, classifyBody, cooldownMs, isFresh } from "./keys";
import { AV_BACKOFF_MS, AV_DAILY_LIMIT, AV_MIN_GAP_MS, AV_TTL_MS, AvUnavailable, type AvFn, type AvStore, type CacheRow, type FetchResult, type LoadResult, type Norm, type Reserve, type StaleReason } from "./types";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function success(row: CacheRow): boolean {
  return row.payload.error == null;
}

function envelope(data: Record<string, unknown>, fetchedAt: number, cached: boolean, stale: boolean, staleReason?: StaleReason): Record<string, unknown> {
  return {
    ...data,
    source: "alpha_vantage",
    fetched_at: iso(fetchedAt),
    cached,
    stale,
    ...(stale && staleReason ? { stale_reason: staleReason } : {}),
  };
}

function done(status: number, body: Record<string, unknown>): LoadResult {
  return { ok: status < 400, status, body };
}

async function takeSlot(store: AvStore, now: () => number, sleep: (ms: number) => Promise<void>): Promise<Reserve> {
  let slot = await store.reserve(now());
  if (!slot.ok && slot.reason === "pace") {
    await sleep(Math.min(Math.max(slot.waitMs, 0), AV_MIN_GAP_MS));
    slot = await store.reserve(now());
  }
  return slot;
}

async function rememberRetry(store: AvStore, key: string, retryAfter: number, note: StaleReason) {
  try {
    await store.markRetry(key, retryAfter, note);
  } catch (error) {
    if (error instanceof AvUnavailable) throw error;
  }
}

export async function loadCached(input: {
  fn: AvFn;
  params: Record<string, string>;
  store: AvStore;
  fetchAv: (fn: AvFn, params: Record<string, string>) => Promise<FetchResult>;
  normalize: (fn: AvFn, body: unknown, text: string | undefined, params: Record<string, string>) => Norm;
  now: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<LoadResult> {
  const sleep = input.sleep ?? delay;
  const key = avCacheKey(input.fn, input.params);
  const hit = await input.store.get(key);
  const t = input.now();

  if (hit && success(hit) && isFresh(input.fn, hit.fetchedAt, t)) {
    return done(200, envelope(hit.payload, hit.fetchedAt, true, false));
  }
  if (hit && hit.retryAfter != null && hit.retryAfter > t) {
    if (success(hit)) return done(200, envelope(hit.payload, hit.fetchedAt, true, true, hit.note ?? "upstream"));
    if (hit.payload.error === "symbol_not_found") return done(404, notFoundBody(hit.fetchedAt, true));
    if (hit.note === "rate_limited") return done(429, { error: "alpha_vantage_rate_limited", source: "alpha_vantage" });
    return done(502, { error: "alpha_vantage_upstream", source: "alpha_vantage" });
  }

  const slot = await takeSlot(input.store, input.now, sleep);
  if (!slot.ok) {
    const reason: StaleReason = slot.reason === "daily" ? "daily_limit" : slot.reason === "pace" ? "pace" : "rate_limited";
    if (hit && success(hit)) return done(200, envelope(hit.payload, hit.fetchedAt, true, true, reason));
    const error = slot.reason === "daily" ? "alpha_vantage_daily_limit" : "alpha_vantage_rate_limited";
    return done(429, { error, source: "alpha_vantage", limit: AV_DAILY_LIMIT, used: slot.used });
  }

  let fetched: FetchResult;
  try {
    fetched = await input.fetchAv(input.fn, input.params);
  } catch (error) {
    if (error instanceof Error && error.name === "AvNotConfigured") throw error;
    return giveUp(input.store, key, input.fn, input.params, hit, input.now, "upstream");
  }

  const classified = classifyBody(fetched.body);
  if (classified.kind === "rate_limit") {
    try {
      await input.store.cooldown(input.now() + cooldownMs(classified.message, input.now()));
    } catch (error) {
      if (error instanceof AvUnavailable) throw error;
    }
    return giveUp(input.store, key, input.fn, input.params, hit, input.now, "rate_limited");
  }
  if (classified.kind === "premium") {
    if (hit && success(hit)) return done(200, envelope(hit.payload, hit.fetchedAt, true, true, "upstream"));
    return done(403, { error: "alpha_vantage_premium", source: "alpha_vantage", message: classified.message });
  }
  if (classified.kind === "error" || fetched.httpStatus >= 400) {
    return giveUp(input.store, key, input.fn, input.params, hit, input.now, "upstream");
  }

  const norm = input.normalize(input.fn, fetched.body, fetched.text, input.params);
  if (!norm.ok) {
    if (norm.error === "symbol_not_found") {
      if (hit && success(hit)) {
        await rememberRetry(input.store, key, input.now() + AV_BACKOFF_MS, "upstream");
        return done(200, envelope(hit.payload, hit.fetchedAt, true, true, "upstream"));
      }
      const at = input.now();
      await input.store.put({
        key,
        fn: input.fn,
        params: input.params,
        payload: { error: "symbol_not_found" },
        fetchedAt: at,
        retryAfter: at + AV_TTL_MS[input.fn],
        note: null,
      });
      return done(404, notFoundBody(at, false));
    }
    return giveUp(input.store, key, input.fn, input.params, hit, input.now, "upstream");
  }

  const at = input.now();
  await input.store.put({
    key,
    fn: input.fn,
    params: input.params,
    payload: norm.data,
    fetchedAt: at,
    retryAfter: null,
    note: null,
  });
  return done(200, envelope(norm.data, at, false, false));
}

function notFoundBody(fetchedAt: number, cached: boolean): Record<string, unknown> {
  return { error: "symbol_not_found", source: "alpha_vantage", fetched_at: iso(fetchedAt), cached, stale: false };
}

async function giveUp(
  store: AvStore,
  key: string,
  fn: AvFn,
  params: Record<string, string>,
  hit: CacheRow | null,
  now: () => number,
  reason: StaleReason,
): Promise<LoadResult> {
  const at = now();
  if (hit && success(hit)) {
    await rememberRetry(store, key, at + AV_BACKOFF_MS, reason);
    return done(200, envelope(hit.payload, hit.fetchedAt, true, true, reason));
  }
  await store.put({
    key,
    fn,
    params,
    payload: { error: reason },
    fetchedAt: at,
    retryAfter: at + AV_BACKOFF_MS,
    note: reason,
  });
  if (reason === "rate_limited") return done(429, { error: "alpha_vantage_rate_limited", source: "alpha_vantage" });
  return done(502, { error: "alpha_vantage_upstream", source: "alpha_vantage" });
}
