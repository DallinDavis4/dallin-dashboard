import "server-only";
import { randomUUID } from "node:crypto";
import { hasSupabase, assertConfigured } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { readSpreadOrder } from "./defined-risk";
import { columnOrderType, readEquityOrder } from "./equity-stop";
import { optionsSchema } from "./schema";
import { isMessageAccount } from "./message-target";
import { ROBBY_ACCOUNTS, type ChatLine, type OptionsStructure, type OrderSnapshot, type PortfolioSnapshot, type RobbyAccount, type RobbyIdea, type RobbyStatus } from "./types";

export interface RobbyStore {
  sweepExpired(now: Date): Promise<void>;
  listIdeas(limit: number): Promise<RobbyIdea[]>;
  getIdea(id: string): Promise<RobbyIdea | null>;
  findByClientKey(key: string): Promise<RobbyIdea | null>;
  findByAlpacaOrderId(orderId: string): Promise<RobbyIdea | null>;
  insertIdea(idea: RobbyIdea): Promise<RobbyIdea>;
  /** Writes `next` only when the row is still in `from`. Returns null if someone else moved it. */
  transition(from: RobbyStatus, next: RobbyIdea): Promise<RobbyIdea | null>;
  latestSnapshot(): Promise<PortfolioSnapshot | null>;
  insertSnapshot(snapshot: PortfolioSnapshot): Promise<PortfolioSnapshot>;
  listMessages(userKey: string, limit: number): Promise<ChatLine[]>;
  appendMessage(userKey: string, line: ChatLine): Promise<void>;
}

interface MemoryState {
  ideas: Map<string, RobbyIdea>;
  snapshots: PortfolioSnapshot[];
  messages: Map<string, ChatLine[]>;
}

const globalState = globalThis as unknown as { __robby?: MemoryState };

function memory(): MemoryState {
  if (!globalState.__robby) {
    globalState.__robby = { ideas: new Map(), snapshots: [], messages: new Map() };
  }
  return globalState.__robby;
}

function cloneIdea(idea: RobbyIdea): RobbyIdea {
  return structuredClone(idea);
}

const memoryStore: RobbyStore = {
  async sweepExpired(now) {
    const cutoff = now.getTime();
    for (const idea of memory().ideas.values()) {
      const open = idea.status === "pending" || (idea.status === "approved" && !idea.alpaca_order_id);
      if (open && new Date(idea.expires_at).getTime() <= cutoff) {
        idea.status = "expired";
        idea.updated_at = now.toISOString();
      }
    }
  },
  async listIdeas(limit) {
    return [...memory().ideas.values()]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map(cloneIdea);
  },
  async getIdea(id) {
    const idea = memory().ideas.get(id);
    return idea ? cloneIdea(idea) : null;
  },
  async findByClientKey(key) {
    for (const idea of memory().ideas.values()) {
      if (idea.client_key === key) return cloneIdea(idea);
    }
    return null;
  },
  async findByAlpacaOrderId(orderId) {
    for (const idea of memory().ideas.values()) {
      if (idea.alpaca_order_id === orderId) return cloneIdea(idea);
    }
    return null;
  },
  async insertIdea(idea) {
    const state = memory();
    if (idea.client_key && [...state.ideas.values()].some((row) => row.client_key === idea.client_key)) {
      const err = new Error("duplicate client_key");
      (err as Error & { code?: string }).code = "23505";
      throw err;
    }
    state.ideas.set(idea.id, cloneIdea(idea));
    return cloneIdea(idea);
  },
  async transition(from, next) {
    const current = memory().ideas.get(next.id);
    if (!current || current.status !== from) return null;
    current.status = next.status;
    Object.assign(current, cloneIdea(next));
    return cloneIdea(current);
  },
  async latestSnapshot() {
    const all = memory().snapshots;
    return all.length ? visibleSnapshot(structuredClone(all[all.length - 1])) : null;
  },
  async insertSnapshot(snapshot) {
    memory().snapshots.push(structuredClone(snapshot));
    return structuredClone(snapshot);
  },
  async listMessages(userKey, limit) {
    const rows = memory().messages.get(userKey) ?? [];
    return rows.slice(-limit).map((row) => ({ ...row, kind: row.kind ?? "chat", account: row.account ?? null }));
  },
  async appendMessage(userKey, line) {
    const state = memory();
    const rows = state.messages.get(userKey) ?? [];
    if (rows.some((row) => row.id === line.id)) return;
    rows.push({ ...line, kind: line.kind ?? "chat", account: line.account ?? null });
    state.messages.set(userKey, rows.slice(-200));
  },
};

function knownAccount(raw: unknown): RobbyAccount | null {
  return typeof raw === "string" && (ROBBY_ACCOUNTS as readonly string[]).includes(raw) ? (raw as RobbyAccount) : null;
}

/** Drop ledger values the app no longer offers, so they do not land on the advice tab. */
function visibleSnapshot(snapshot: PortfolioSnapshot): PortfolioSnapshot {
  return {
    ...snapshot,
    accounts: snapshot.accounts.filter((account) => knownAccount(account.account) != null),
  };
}

function num(value: unknown): number | null {
  if (value == null) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function readOptions(value: unknown): OptionsStructure | null {
  if (value == null) return null;
  const parsed = optionsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function readApproval(value: unknown): OrderSnapshot | null {
  if (!value || typeof value !== "object") return null;
  return value as OrderSnapshot;
}

function isCloseMarker(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && (value as { kind?: string }).kind === "close_position");
}

function storedLimit(idea: RobbyIdea): number | null {
  if (idea.equity_order?.type === "stop" || idea.equity_order?.type === "trailing_stop") return null;
  const signed = idea.options?.net_limit ?? idea.limit_price;
  if (signed == null) return null;
  if (signed < 0) return Math.abs(signed);
  if (signed === 0) return null;
  return signed;
}

function fromRow(row: Record<string, unknown>): RobbyIdea | null {
  const account = knownAccount(row.account);
  if (!account) return null;
  const equity = readEquityOrder(row.options);
  const closing = !equity && isCloseMarker(row.options);
  const spread = equity || closing ? null : readSpreadOrder(row.options);
  const columnType = row.order_type === "limit" ? "limit" : row.order_type === "market" ? "market" : null;
  return {
    id: String(row.id),
    client_key: row.client_key == null ? null : String(row.client_key),
    source: row.source === "chat" || row.source === "auto" ? row.source : "robby",
    ticker: String(row.ticker),
    account,
    call: row.call as RobbyIdea["call"],
    side: (row.side as RobbyIdea["side"]) ?? null,
    amount_usd: num(row.amount_usd),
    order_type: equity?.type ?? (spread ? "limit" : columnType),
    limit_price: spread?.net_limit ?? num(row.limit_price),
    thesis: String(row.thesis ?? ""),
    risks: row.risks == null ? null : String(row.risks),
    options: equity || closing ? null : (spread ?? readOptions(row.options)),
    equity_order: equity,
    liquidate: closing,
    instrument: row.instrument === "option" || row.instrument === "crypto" ? row.instrument : "equity",
    occ_symbol: row.occ_symbol == null ? null : String(row.occ_symbol),
    contracts: num(row.contracts) == null ? null : Math.trunc(num(row.contracts) as number),
    order_qty: num(row.order_qty),
    reference_price: num(row.reference_price),
    expires_at: String(row.expires_at),
    status: row.status as RobbyStatus,
    approval: readApproval(row.approval),
    approved_by: row.approved_by == null ? null : String(row.approved_by),
    approved_at: row.approved_at == null ? null : String(row.approved_at),
    rejected_by: row.rejected_by == null ? null : String(row.rejected_by),
    rejected_at: row.rejected_at == null ? null : String(row.rejected_at),
    executed_at: row.executed_at == null ? null : String(row.executed_at),
    fill_price: num(row.fill_price),
    failure_reason: row.failure_reason == null ? null : String(row.failure_reason),
    reported_at: row.reported_at == null ? null : String(row.reported_at),
    alpaca_order_id: row.alpaca_order_id == null ? null : String(row.alpaca_order_id),
    alpaca_status: row.alpaca_status == null ? null : String(row.alpaca_status),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function toRow(idea: RobbyIdea) {
  return {
    id: idea.id,
    client_key: idea.client_key,
    source: idea.source,
    ticker: idea.ticker,
    account: idea.account,
    call: idea.call,
    side: idea.side,
    amount_usd: idea.amount_usd,
    order_type: idea.equity_order ? columnOrderType(idea.equity_order.type) : idea.options?.net_limit === 0 ? "market" : columnOrderType(idea.order_type),
    limit_price: storedLimit(idea),
    thesis: idea.thesis,
    risks: idea.risks,
    options: idea.liquidate ? { kind: "close_position" } : (idea.equity_order ?? idea.options),
    instrument: idea.instrument,
    occ_symbol: idea.occ_symbol,
    contracts: idea.contracts,
    order_qty: idea.order_qty,
    reference_price: idea.reference_price,
    status: idea.status,
    expires_at: idea.expires_at,
    approval: idea.approval,
    approved_by: idea.approved_by,
    approved_at: idea.approved_at,
    rejected_by: idea.rejected_by,
    rejected_at: idea.rejected_at,
    executed_at: idea.executed_at,
    fill_price: idea.fill_price,
    failure_reason: idea.failure_reason,
    reported_at: idea.reported_at,
    alpaca_order_id: idea.alpaca_order_id,
    alpaca_status: idea.alpaca_status,
    created_at: idea.created_at,
    updated_at: idea.updated_at,
  };
}

function fail(what: string, error: { message: string; code?: string }): never {
  const err = new Error(`${what}: ${error.message}`) as Error & { code?: string };
  err.code = error.code;
  throw err;
}

function db() {
  return supabaseAdmin();
}

const supabaseStore: RobbyStore = {
  async sweepExpired(now) {
    const { error } = await db()
      .from("robby_ideas")
      .update({ status: "expired", updated_at: now.toISOString() } as never)
      .in("status", ["pending", "approved"])
      .is("alpaca_order_id", null)
      .lte("expires_at", now.toISOString());
    if (error) fail("sweep ideas", error);
  },
  async listIdeas(limit) {
    const { data, error } = await db().from("robby_ideas").select("*").order("created_at", { ascending: false }).limit(limit);
    if (error) fail("list ideas", error);
    return (data as Record<string, unknown>[]).flatMap((row) => {
      const idea = fromRow(row);
      return idea ? [idea] : [];
    });
  },
  async getIdea(id) {
    const { data, error } = await db().from("robby_ideas").select("*").eq("id", id).maybeSingle();
    if (error) fail("get idea", error);
    return data ? fromRow(data as Record<string, unknown>) : null;
  },
  async findByClientKey(key) {
    const { data, error } = await db().from("robby_ideas").select("*").eq("client_key", key).maybeSingle();
    if (error) fail("find idea", error);
    return data ? fromRow(data as Record<string, unknown>) : null;
  },
  async findByAlpacaOrderId(orderId) {
    const { data, error } = await db().from("robby_ideas").select("*").eq("alpaca_order_id", orderId).maybeSingle();
    if (error) fail("find order", error);
    return data ? fromRow(data as Record<string, unknown>) : null;
  },
  async insertIdea(idea) {
    const { data, error } = await db().from("robby_ideas").insert(toRow(idea) as never).select("*").single();
    if (error) fail("insert idea", error);
    const saved = fromRow(data as Record<string, unknown>);
    if (!saved) fail("insert idea", { message: "saved row has an unknown account" });
    return saved;
  },
  async transition(from, next) {
    const { data, error } = await db()
      .from("robby_ideas")
      .update(toRow(next) as never)
      .eq("id", next.id)
      .eq("status", from)
      .select("*")
      .maybeSingle();
    if (error) fail("update idea", error);
    return data ? fromRow(data as Record<string, unknown>) : null;
  },
  async latestSnapshot() {
    const { data, error } = await db().from("robby_snapshots").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) fail("read snapshot", error);
    if (!data) return null;
    const row = data as Record<string, unknown>;
    return visibleSnapshot({
      id: String(row.id),
      as_of: String(row.as_of),
      accounts: row.accounts as PortfolioSnapshot["accounts"],
      created_at: String(row.created_at),
    });
  },
  async insertSnapshot(snapshot) {
    const { data, error } = await db()
      .from("robby_snapshots")
      .insert({ id: snapshot.id, as_of: snapshot.as_of, accounts: snapshot.accounts, created_at: snapshot.created_at } as never)
      .select("*")
      .single();
    if (error) fail("insert snapshot", error);
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      as_of: String(row.as_of),
      accounts: row.accounts as PortfolioSnapshot["accounts"],
      created_at: String(row.created_at),
    };
  },
  async listMessages(userKey, limit) {
    const selected = await db()
      .from("robby_messages")
      .select("id, role, body, kind, account, created_at")
      .eq("user_key", userKey)
      .order("created_at", { ascending: false })
      .limit(limit);
    const missingAccount = selected.error && /account/i.test(selected.error.message);
    const result = missingAccount
      ? await db()
          .from("robby_messages")
          .select("id, role, body, kind, created_at")
          .eq("user_key", userKey)
          .order("created_at", { ascending: false })
          .limit(limit)
      : selected;
    if (result.error) fail("list messages", result.error);
    return (result.data as Record<string, unknown>[])
      .reverse()
      .map((row) => ({
        id: String(row.id),
        role: row.role === "assistant" ? "assistant" : "user",
        body: String(row.body),
        kind: row.kind === "weekly_recap" ? "weekly_recap" : "chat",
        account: isMessageAccount(row.account) ? row.account : null,
        created_at: String(row.created_at),
      }));
  },
  async appendMessage(userKey, line) {
    const { error } = await db().from("robby_messages").upsert(
      {
        id: line.id,
        user_key: userKey,
        role: line.role,
        body: line.body,
        kind: line.kind,
        account: line.account ?? null,
        created_at: line.created_at,
      } as never,
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (error) fail("save message", error);
    const older = await db()
      .from("robby_messages")
      .select("id")
      .eq("user_key", userKey)
      .order("created_at", { ascending: false })
      .range(200, 400);
    if (older.error) fail("trim messages", older.error);
    const ids = (older.data as { id: string }[] | null)?.map((row) => row.id) ?? [];
    if (ids.length > 0) {
      const removed = await db().from("robby_messages").delete().in("id", ids);
      if (removed.error) fail("trim messages", removed.error);
    }
  },
};

export function getRobbyStore(): RobbyStore {
  assertConfigured();
  if (!hasSupabase) return memoryStore;
  return supabaseStore;
}

export function newId(): string {
  return randomUUID();
}
