import { z } from "zod";
import { parseAlpacaSlot, slotForRobbyAccount, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { formatIssues } from "./schema";
import {
  MIX_SLEEVES,
  WATCHLIST_SLEEVES,
  WATCHLIST_STATUSES,
  type SleeveMixSnapshot,
  type SleeveWeight,
  type WatchlistEntry,
  type WatchlistSnapshot,
} from "./desk";

const ticker = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9./-]{0,23}$/, "use a ticker like VTI, BTC/USD, or CSCO");

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const isoWhen = z.union([isoDay, z.iso.datetime({ offset: true })]);

const watchlistEntrySchema = z
  .object({
    ticker,
    sleeve_fit: z.enum(WATCHLIST_SLEEVES),
    source: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9_&+-]+$/, "use a short source id such as s&p1500_screen or manual"),
    added_at: isoWhen,
    thesis: z.string().trim().min(1).max(280),
    buy_trigger: z.string().trim().min(1).max(280),
    kill_signal: z.string().trim().min(1).max(280),
    catalyst: z.string().trim().min(1).max(160).nullable().optional(),
    catalyst_date: isoDay.nullable().optional(),
    status: z.enum(WATCHLIST_STATUSES),
    last_reviewed: isoWhen,
    current_price: z.number().finite().positive().max(1_000_000).nullable().optional(),
    distance_to_trigger: z.number().finite().min(-100).max(100).nullable().optional(),
  })
  .strict();

export const watchlistBodySchema = z
  .object({
    as_of: z.iso.datetime({ offset: true }).optional(),
    entries: z.array(watchlistEntrySchema).max(200),
  })
  .strict()
  .superRefine((value, ctx) => {
    const tickers = value.entries.map((entry) => entry.ticker);
    if (new Set(tickers).size !== tickers.length) {
      ctx.addIssue({ code: "custom", path: ["entries"], message: "each ticker may appear once" });
    }
  });

const sleeveWeightSchema = z
  .object({
    sleeve: z.enum(MIX_SLEEVES),
    actual: z.number().finite().min(0).max(1),
    target: z.number().finite().min(0).max(1),
  })
  .strict();

export const sleeveMixBodySchema = z
  .object({
    account: z.string().trim().min(1).max(32).optional(),
    as_of: z.iso.datetime({ offset: true }).optional(),
    note: z.string().trim().min(1).max(280).nullable().optional(),
    sleeves: z.array(sleeveWeightSchema).length(4),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = value.sleeves.map((row) => row.sleeve);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["sleeves"], message: "each sleeve may appear once" });
    }
    for (const sleeve of MIX_SLEEVES) {
      if (!ids.includes(sleeve)) {
        ctx.addIssue({ code: "custom", path: ["sleeves"], message: `missing sleeve ${sleeve}` });
      }
    }
  });

type ParseFailure = { ok: false; error: string; issues: unknown };

function normalizeEntry(entry: z.infer<typeof watchlistEntrySchema>): WatchlistEntry {
  return {
    ticker: entry.ticker,
    sleeve_fit: entry.sleeve_fit,
    source: entry.source,
    added_at: entry.added_at,
    thesis: entry.thesis,
    buy_trigger: entry.buy_trigger,
    kill_signal: entry.kill_signal,
    catalyst: entry.catalyst ?? null,
    catalyst_date: entry.catalyst_date ?? null,
    status: entry.status,
    last_reviewed: entry.last_reviewed,
    current_price: entry.current_price ?? null,
    distance_to_trigger: entry.distance_to_trigger ?? null,
  };
}

export function parseWatchlist(data: unknown, now = new Date()): { ok: true; value: Omit<WatchlistSnapshot, "updated_at"> } | ParseFailure {
  const parsed = watchlistBodySchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: formatIssues(parsed.error), issues: parsed.error.issues };
  return {
    ok: true,
    value: {
      as_of: parsed.data.as_of ?? now.toISOString(),
      entries: parsed.data.entries.map(normalizeEntry),
    },
  };
}

/** Query or body may use 100k / 1k, or the ledger ids alpaca_paper / alpaca_paper_1k. */
export function parseDeskAccount(raw: unknown): { ok: true; slot: AlpacaSlot } | { ok: false; error: string } {
  if (raw == null || raw === "") return { ok: true, slot: "100k" };
  if (typeof raw === "string") {
    const ledger = slotForRobbyAccount(raw);
    if (ledger) return { ok: true, slot: ledger };
  }
  return parseAlpacaSlot(raw);
}

export function resolveDeskAccount(query: unknown, bodyAccount: unknown): { ok: true; slot: AlpacaSlot } | { ok: false; error: string } {
  const querySet = query != null && query !== "";
  const bodySet = bodyAccount != null && bodyAccount !== "";
  const fromQuery = parseDeskAccount(querySet ? query : undefined);
  const fromBody = parseDeskAccount(bodySet ? bodyAccount : undefined);
  if (querySet && !fromQuery.ok) return fromQuery;
  if (bodySet && !fromBody.ok) return fromBody;
  if (querySet && bodySet && fromQuery.ok && fromBody.ok && fromQuery.slot !== fromBody.slot) {
    return { ok: false, error: "account in the query and the body must match" };
  }
  if (bodySet && fromBody.ok) return fromBody;
  if (querySet && fromQuery.ok) return fromQuery;
  return { ok: true, slot: "100k" };
}

export function parseSleeveMix(
  data: unknown,
  slot: AlpacaSlot,
  now = new Date(),
): { ok: true; value: Omit<SleeveMixSnapshot, "updated_at"> } | ParseFailure {
  const parsed = sleeveMixBodySchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: formatIssues(parsed.error), issues: parsed.error.issues };
  const sleeves: SleeveWeight[] = MIX_SLEEVES.map((sleeve) => {
    const row = parsed.data.sleeves.find((item) => item.sleeve === sleeve)!;
    return { sleeve, actual: roundWeight(row.actual), target: roundWeight(row.target) };
  });
  return {
    ok: true,
    value: {
      account: slot,
      as_of: parsed.data.as_of ?? now.toISOString(),
      note: parsed.data.note ?? null,
      sleeves,
    },
  };
}

function roundWeight(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
