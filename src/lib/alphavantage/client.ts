import "server-only";
import { hasSupabase, isDemoMode, isProduction } from "@/lib/env";
import { loadCached } from "./load";
import { createMemoryStore } from "./memory";
import { normalizeAv } from "./normalize";
import { queryFor } from "./params";
import { supabaseAvStore } from "./store";
import { AV_DAILY_LIMIT, AV_TTL_SECONDS, AvUnavailable, type AvStore, type FetchResult, type LoadResult } from "./types";

let memory: AvStore | null = null;

export function alphaVantageConfigured(): boolean {
  return Boolean(process.env.ALPHA_VANTAGE_API_KEY?.trim());
}

/** Demo mode keeps an in-process cache. Production counts requests in Supabase. */
export function getAvStore(): AvStore {
  if (!hasSupabase) {
    if (isProduction) throw new AvUnavailable();
    memory ??= createMemoryStore();
    return memory;
  }
  return supabaseAvStore;
}

function endpoint(): string {
  const live = "https://www.alphavantage.co/query";
  if (!isDemoMode) return live;
  const test = process.env.ALPHA_VANTAGE_TEST_URL?.trim();
  if (!test) return live;
  try {
    const url = new URL(test);
    if (url.protocol !== "http:" && url.protocol !== "https:") return live;
    return url.toString();
  } catch {
    return live;
  }
}

/**
 * Server-side Alpha Vantage call. The key is appended here and is never returned or logged.
 * ALPHA_VANTAGE_TEST_URL is honored only in local demo mode.
 */
export async function fetchAlphaVantage(fn: string, params: Record<string, string>): Promise<FetchResult> {
  const key = process.env.ALPHA_VANTAGE_API_KEY?.trim();
  if (!key) {
    const missing = new Error("alpha_vantage_not_configured");
    missing.name = "AvNotConfigured";
    throw missing;
  }
  const url = new URL(endpoint());
  url.searchParams.set("function", fn);
  for (const [name, value] of Object.entries(params)) {
    if (name.toLowerCase() === "apikey" || name.toLowerCase() === "api_key") continue;
    url.searchParams.set(name, value);
  }
  url.searchParams.set("apikey", key);
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new Error("alphavantage request failed");
  }
  const text = await res.text();
  if (text.length > 2_000_000) return { httpStatus: 502, body: { "Error Message": "response too large" }, text: "" };
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return { httpStatus: res.status, body: JSON.parse(trimmed) as unknown, text: trimmed };
    } catch {
      return { httpStatus: res.status, body: null, text: trimmed };
    }
  }
  return { httpStatus: res.status, body: null, text: trimmed };
}

export async function usageReport(store: AvStore, now: number): Promise<Record<string, unknown>> {
  const [usage, cache] = await Promise.all([store.usage(now), store.stats(now)]);
  return {
    source: "alpha_vantage",
    configured: true,
    day: usage.day,
    limit: AV_DAILY_LIMIT,
    used: usage.used,
    remaining: Math.max(0, AV_DAILY_LIMIT - usage.used),
    requests_per_second: 1,
    cooldown_until: usage.cooldownUntil,
    cache,
    ttls_seconds: AV_TTL_SECONDS,
  };
}

export async function runAlphaVantage(kind: string, url: URL, store: AvStore = getAvStore(), now: () => number = () => Date.now()): Promise<LoadResult> {
  if (kind === "usage") return { ok: true, status: 200, body: await usageReport(store, now()) };
  const query = queryFor(kind, url);
  return loadCached({
    fn: query.fn,
    params: query.params,
    store,
    fetchAv: fetchAlphaVantage,
    normalize: normalizeAv,
    now,
  });
}
