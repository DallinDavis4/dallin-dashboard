import "server-only";
import type { AlpacaSlot } from "@/lib/alpaca-accounts";
import { hasSupabase, assertConfigured } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { RobbyError } from "./errors";
import type { SleeveMixSnapshot, SleeveWeight, WatchlistEntry, WatchlistSnapshot } from "./desk";
import { MIX_SLEEVES, WATCHLIST_SLEEVES, WATCHLIST_STATUSES } from "./desk";

export const WATCHLIST_MIGRATION = "supabase/migrations/20261229230000_robby_watchlist_sleeves.sql";

interface DeskMemory {
  watchlist: WatchlistSnapshot | null;
  sleeves: Partial<Record<AlpacaSlot, SleeveMixSnapshot>>;
}

const globalState = globalThis as unknown as { __robbyDesk?: DeskMemory };

function memory(): DeskMemory {
  if (!globalState.__robbyDesk) globalState.__robbyDesk = { watchlist: null, sleeves: {} };
  return globalState.__robbyDesk;
}

function missingTable(error: { message: string; code?: string }): boolean {
  return error.code === "42P01" || /robby_watchlist|robby_sleeve_mix|schema cache/i.test(error.message);
}

function failDesk(what: string, error: { message: string; code?: string }): never {
  if (missingTable(error)) {
    throw new RobbyError(`Apply ${WATCHLIST_MIGRATION} before using the watchlist or sleeve mix. Deploy does not apply it.`, 409);
  }
  const err = new Error(`${what}: ${error.message}`) as Error & { code?: string };
  err.code = error.code;
  throw err;
}

function asWatchlist(row: Record<string, unknown> | null): WatchlistSnapshot | null {
  if (!row) return null;
  const entries = Array.isArray(row.entries) ? row.entries.flatMap((item) => (readEntry(item) ? [readEntry(item)!] : [])) : [];
  return {
    as_of: String(row.as_of),
    entries,
    updated_at: String(row.updated_at),
  };
}

function readEntry(value: unknown): WatchlistEntry | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.ticker !== "string") return null;
  if (!WATCHLIST_SLEEVES.includes(row.sleeve_fit as WatchlistEntry["sleeve_fit"])) return null;
  if (!WATCHLIST_STATUSES.includes(row.status as WatchlistEntry["status"])) return null;
  return {
    ticker: row.ticker,
    sleeve_fit: row.sleeve_fit as WatchlistEntry["sleeve_fit"],
    source: String(row.source ?? ""),
    added_at: String(row.added_at ?? ""),
    thesis: String(row.thesis ?? ""),
    buy_trigger: String(row.buy_trigger ?? ""),
    kill_signal: String(row.kill_signal ?? ""),
    catalyst: row.catalyst == null ? null : String(row.catalyst),
    catalyst_date: row.catalyst_date == null ? null : String(row.catalyst_date),
    status: row.status as WatchlistEntry["status"],
    last_reviewed: String(row.last_reviewed ?? ""),
    current_price: typeof row.current_price === "number" ? row.current_price : null,
    distance_to_trigger: typeof row.distance_to_trigger === "number" ? row.distance_to_trigger : null,
  };
}

function asSleeves(row: Record<string, unknown> | null, slot: AlpacaSlot): SleeveMixSnapshot | null {
  if (!row) return null;
  const sleeves = Array.isArray(row.sleeves)
    ? row.sleeves.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const next = item as Record<string, unknown>;
        if (!MIX_SLEEVES.includes(next.sleeve as SleeveWeight["sleeve"])) return [];
        const actual = Number(next.actual);
        const target = Number(next.target);
        if (!Number.isFinite(actual) || !Number.isFinite(target)) return [];
        return [{ sleeve: next.sleeve as SleeveWeight["sleeve"], actual, target }];
      })
    : [];
  if (sleeves.length !== 4) return null;
  return {
    account: slot,
    as_of: String(row.as_of),
    note: row.note == null ? null : String(row.note),
    sleeves,
    updated_at: String(row.updated_at),
  };
}

export async function readWatchlist(): Promise<{ snapshot: WatchlistSnapshot | null; ready: boolean }> {
  assertConfigured();
  if (!hasSupabase) return { snapshot: memory().watchlist ? structuredClone(memory().watchlist) : null, ready: true };
  const { data, error } = await supabaseAdmin().from("robby_watchlist").select("*").eq("id", "shared").maybeSingle();
  if (error) {
    if (missingTable(error)) return { snapshot: null, ready: false };
    failDesk("read watchlist", error);
  }
  return { snapshot: asWatchlist(data as Record<string, unknown> | null), ready: true };
}

export async function writeWatchlist(snapshot: Omit<WatchlistSnapshot, "updated_at">): Promise<WatchlistSnapshot> {
  assertConfigured();
  const saved: WatchlistSnapshot = { ...snapshot, entries: structuredClone(snapshot.entries), updated_at: new Date().toISOString() };
  if (!hasSupabase) {
    memory().watchlist = structuredClone(saved);
    return structuredClone(saved);
  }
  const { data, error } = await supabaseAdmin()
    .from("robby_watchlist")
    .upsert({ id: "shared", as_of: saved.as_of, entries: saved.entries, updated_at: saved.updated_at } as never)
    .select("*")
    .single();
  if (error) failDesk("save watchlist", error);
  return asWatchlist(data as Record<string, unknown>) ?? saved;
}

export async function readSleeveMix(slot: AlpacaSlot): Promise<{ snapshot: SleeveMixSnapshot | null; ready: boolean }> {
  assertConfigured();
  if (!hasSupabase) {
    const row = memory().sleeves[slot];
    return { snapshot: row ? structuredClone(row) : null, ready: true };
  }
  const { data, error } = await supabaseAdmin().from("robby_sleeve_mix").select("*").eq("account", slot).maybeSingle();
  if (error) {
    if (missingTable(error)) return { snapshot: null, ready: false };
    failDesk("read sleeve mix", error);
  }
  return { snapshot: asSleeves(data as Record<string, unknown> | null, slot), ready: true };
}

export async function writeSleeveMix(snapshot: Omit<SleeveMixSnapshot, "updated_at">): Promise<SleeveMixSnapshot> {
  assertConfigured();
  const saved: SleeveMixSnapshot = { ...snapshot, sleeves: structuredClone(snapshot.sleeves), updated_at: new Date().toISOString() };
  if (!hasSupabase) {
    memory().sleeves[saved.account] = structuredClone(saved);
    return structuredClone(saved);
  }
  const { data, error } = await supabaseAdmin()
    .from("robby_sleeve_mix")
    .upsert({
      account: saved.account,
      as_of: saved.as_of,
      note: saved.note,
      sleeves: saved.sleeves,
      updated_at: saved.updated_at,
    } as never)
    .select("*")
    .single();
  if (error) failDesk("save sleeve mix", error);
  return asSleeves(data as Record<string, unknown>, saved.account) ?? saved;
}
