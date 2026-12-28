import "server-only";
import { slotForRobbyAccount } from "@/lib/alpaca-accounts";
import { hasAlpaca, tradingMode, effectiveOrderCapUsd, withAlpacaSlot } from "@/lib/alpaca";
import { paperOrderCapUsd } from "@/lib/order-cap";
import { allowedEmail, hasSupabase } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { assertCanSend, placeConfirmedEquity } from "./broker";
import { tradeTicket } from "./trade-ticket";
import { approveIdea, decideMessage, decideStatus, isPastExpiry, rejectIdea, reportResult } from "./decide";
import { RobbyError } from "./errors";
import { getRobbyStore, newId } from "./store";
import type { ChatLine, IdeaDraft, OrderEcho, PortfolioSnapshot, ResultBody, RobbyIdea, RobbySource, RobbyState } from "./types";
import type { SnapshotBody } from "./schema";

function duplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}

function fresh(draft: IdeaDraft, source: RobbySource, now: Date): RobbyIdea {
  const iso = now.toISOString();
  return {
    id: newId(),
    client_key: draft.client_key ?? null,
    source,
    ticker: draft.ticker,
    account: draft.account,
    call: draft.call,
    side: draft.side,
    amount_usd: draft.amount_usd,
    order_type: draft.order_type,
    limit_price: draft.limit_price,
    thesis: draft.thesis,
    risks: draft.risks,
    options: draft.options,
    reference_price: draft.reference_price,
    expires_at: draft.expires_at,
    instrument: draft.instrument,
    occ_symbol: draft.occ_symbol,
    contracts: draft.contracts,
    order_qty: draft.order_qty,
    status: "pending",
    approval: null,
    approved_by: null,
    approved_at: null,
    rejected_by: null,
    rejected_at: null,
    executed_at: null,
    fill_price: null,
    failure_reason: null,
    reported_at: null,
    alpaca_order_id: null,
    alpaca_status: null,
    created_at: iso,
    updated_at: iso,
  };
}

function replacePending(existing: RobbyIdea, draft: IdeaDraft, now: Date): RobbyIdea {
  return {
    ...existing,
    ticker: draft.ticker,
    account: draft.account,
    call: draft.call,
    side: draft.side,
    amount_usd: draft.amount_usd,
    order_type: draft.order_type,
    limit_price: draft.limit_price,
    thesis: draft.thesis,
    risks: draft.risks,
    options: draft.options,
    reference_price: draft.reference_price,
    expires_at: draft.expires_at,
    instrument: draft.instrument,
    occ_symbol: draft.occ_symbol,
    contracts: draft.contracts,
    order_qty: draft.order_qty,
    client_key: draft.client_key ?? existing.client_key,
    updated_at: now.toISOString(),
  };
}

function applyDecision(result: ReturnType<typeof approveIdea>): RobbyIdea {
  if (!result.ok) throw new RobbyError(decideMessage(result.error), decideStatus(result.error));
  return result.idea;
}

export async function loadState(): Promise<RobbyState> {
  const store = getRobbyStore();
  const now = new Date();
  await store.sweepExpired(now);
  const [ideas, snapshot] = await Promise.all([store.listIdeas(100), store.latestSnapshot()]);
  return {
    ideas,
    snapshot,
    server_time: now.toISOString(),
    trading: {
      mode: tradingMode(),
      max_order_usd: effectiveOrderCapUsd(),
      paper_max_order_usd: paperOrderCapUsd(process.env.ALPACA_PAPER_MAX_ORDER_USD),
      connected: hasAlpaca(),
    },
    weekly: null,
    notes: [],
  };
}

export async function loadQueue(): Promise<{ pending: RobbyIdea[]; approved: RobbyIdea[]; server_time: string }> {
  const state = await loadState();
  return {
    pending: state.ideas.filter((idea) => idea.status === "pending"),
    approved: state.ideas.filter((idea) => idea.status === "approved"),
    server_time: state.server_time,
  };
}

export async function createIdea(draft: IdeaDraft, source: RobbySource): Promise<RobbyIdea> {
  const store = getRobbyStore();
  const now = new Date();
  await store.sweepExpired(now);
  if (draft.client_key) {
    const existing = await store.findByClientKey(draft.client_key);
    if (existing) {
      if (existing.status !== "pending") return existing;
      const saved = await store.transition("pending", replacePending(existing, draft, now));
      if (!saved) throw new RobbyError("This idea changed. Refresh and try again.", 409);
      return saved;
    }
  }
  try {
    return await store.insertIdea(fresh(draft, source, now));
  } catch (error) {
    if (draft.client_key && duplicateKey(error)) {
      const existing = await store.findByClientKey(draft.client_key);
      if (existing) return existing;
    }
    throw error;
  }
}

export async function updateIdea(id: string, draft: IdeaDraft): Promise<RobbyIdea> {
  const store = getRobbyStore();
  const now = new Date();
  await store.sweepExpired(now);
  const existing = await store.getIdea(id);
  if (!existing) throw new RobbyError("Idea not found", 404);
  if (isPastExpiry(existing, now) || existing.status === "expired") {
    throw new RobbyError("This idea expired at the end of the trading day.", 409);
  }
  if (existing.status !== "pending") throw new RobbyError("Only a pending idea can be updated", 409);
  try {
    const saved = await store.transition("pending", replacePending(existing, draft, now));
    if (!saved) throw new RobbyError("This idea changed. Refresh and try again.", 409);
    return saved;
  } catch (error) {
    if (duplicateKey(error)) throw new RobbyError("client_key is already in use", 409);
    throw error;
  }
}

async function transitionDecision(id: string, next: RobbyIdea, from: RobbyIdea["status"]): Promise<RobbyIdea> {
  const saved = await getRobbyStore().transition(from, next);
  if (!saved) throw new RobbyError("This idea changed. Refresh and try again.", 409);
  return saved;
}

export async function approveOwned(id: string, echo: OrderEcho, actor: string, email: string | null): Promise<RobbyIdea> {
  const store = getRobbyStore();
  const now = new Date();
  await store.sweepExpired(now);
  const idea = await store.getIdea(id);
  if (!idea) throw new RobbyError("Idea not found", 404);
  const next = applyDecision(approveIdea(idea, echo, actor, now));
  const ticket = tradeTicket(next);
  if (!ticket) throw new RobbyError("This idea is advice only", 403);
  const slot = slotForRobbyAccount(next.account);
  if (!slot) throw new RobbyError("This idea is advice only", 403);
  return withAlpacaSlot(slot, async () => {
    await assertCanSend(ticket, email);
    const saved = await transitionDecision(id, next, idea.status);
    return placeConfirmedEquity(saved, email);
  });
}

export async function rejectOwned(id: string, actor: string): Promise<RobbyIdea> {
  const store = getRobbyStore();
  const now = new Date();
  await store.sweepExpired(now);
  const idea = await store.getIdea(id);
  if (!idea) throw new RobbyError("Idea not found", 404);
  const next = applyDecision(rejectIdea(idea, actor, now));
  return transitionDecision(id, next, idea.status);
}

export async function reportOwned(id: string, result: ResultBody): Promise<RobbyIdea> {
  const store = getRobbyStore();
  const now = new Date();
  await store.sweepExpired(now);
  const idea = await store.getIdea(id);
  if (!idea) throw new RobbyError("Idea not found", 404);
  const next = applyDecision(reportResult(idea, result, now));
  return transitionDecision(id, next, idea.status);
}

export async function saveSnapshot(body: SnapshotBody & { as_of: string }): Promise<PortfolioSnapshot> {
  const snapshot: PortfolioSnapshot = {
    id: newId(),
    as_of: body.as_of,
    accounts: body.accounts.map((account) => ({
      account: account.account,
      equity_usd: account.equity_usd,
      cash_usd: account.cash_usd,
      peak_equity_usd: account.peak_equity_usd ?? null,
      holdings: account.holdings,
    })),
    created_at: new Date().toISOString(),
  };
  return getRobbyStore().insertSnapshot(snapshot);
}

/** Demo mode shares one thread. With Supabase, Robby's posts go to the owner's auth user. */
export async function ownerChatKey(): Promise<string> {
  if (!hasSupabase) return "demo";
  const email = allowedEmail();
  if (!email) throw new RobbyError("ALLOWED_EMAIL is not set", 500);
  const { data, error } = await supabaseAdmin().auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) throw new Error(error.message);
  const user = data.users.find((row) => row.email?.toLowerCase() === email);
  if (!user) throw new RobbyError("The owner has not signed in yet, so there is no chat thread to write to.", 409);
  return user.id;
}

export async function listOwnerMessages(userKey: string): Promise<ChatLine[]> {
  return getRobbyStore().listMessages(userKey, 200);
}

export async function listChat(userKey: string): Promise<ChatLine[]> {
  return (await listOwnerMessages(userKey)).filter((line) => line.kind !== "weekly_recap" && line.account == null);
}

export async function addChat(userKey: string, line: ChatLine): Promise<void> {
  try {
    await getRobbyStore().appendMessage(userKey, { ...line, account: line.account ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (line.account && /account/i.test(message)) {
      throw new RobbyError(
        "Apply supabase/migrations/20261228220000_robby_message_account.sql before posting a message with account. Deploy does not apply it.",
        409,
      );
    }
    throw error;
  }
}
