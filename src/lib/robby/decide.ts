import { equityTicket } from "./equity-order";
import { tradeTicket } from "./trade-ticket";
import type { OrderEcho, OrderSnapshot, ResultBody, RobbyIdea } from "./types";

export type DecideError =
  | "not_pending"
  | "not_approved"
  | "expired"
  | "advice_only"
  | "not_executable"
  | "order_mismatch";

export type DecideResult = { ok: true; idea: RobbyIdea } | { ok: false; error: DecideError };

const EXECUTABLE = new Set(["buy", "sell", "trim"]);

export function isPastExpiry(idea: Pick<RobbyIdea, "status" | "expires_at">, now: Date): boolean {
  if (idea.status !== "pending" && idea.status !== "approved") return false;
  return new Date(idea.expires_at).getTime() <= now.getTime();
}

/** Approve sends an MCP equity order. Options, crypto, and the individual account cannot. */
export function canApprove(idea: RobbyIdea, now: Date): boolean {
  return (
    idea.status === "pending" &&
    !isPastExpiry(idea, now) &&
    EXECUTABLE.has(idea.call) &&
    tradeTicket(idea) != null
  );
}

export function orderSnapshot(idea: RobbyIdea): OrderSnapshot {
  return {
    ticker: idea.ticker,
    account: idea.account,
    call: idea.call,
    side: idea.side,
    amount_usd: idea.amount_usd,
    order_type: idea.order_type,
    limit_price: idea.limit_price,
    options: idea.options,
    thesis: idea.thesis,
    risks: idea.risks,
    qty: tradeTicket(idea)?.qty ?? equityTicket(idea)?.qty ?? null,
    notional: tradeTicket(idea)?.notional ?? equityTicket(idea)?.notional ?? null,
    occ_symbol: tradeTicket(idea)?.instrument === "option" ? tradeTicket(idea)?.symbol ?? null : null,
    contracts: tradeTicket(idea)?.contracts ?? null,
    time_in_force: tradeTicket(idea)?.time_in_force ?? null,
  };
}

export function orderEcho(idea: RobbyIdea): OrderEcho | null {
  if (idea.side == null || idea.order_type == null) return null;
  const ticket = tradeTicket(idea);
  if (idea.amount_usd == null && !ticket) return null;
  return {
    ticker: idea.ticker,
    account: idea.account,
    call: idea.call,
    side: idea.side,
    amount_usd: idea.amount_usd ?? ticket?.estimated_usd ?? 0,
    order_type: idea.order_type,
    limit_price: idea.limit_price,
    options: idea.options,
    thesis: idea.thesis,
    risks: idea.risks,
    qty: ticket?.qty ?? null,
    notional: ticket?.notional ?? null,
    occ_symbol: ticket?.instrument === "option" ? ticket.symbol : null,
    contracts: ticket?.contracts ?? null,
    time_in_force: ticket?.time_in_force ?? null,
  };
}

function cents(n: number): number {
  return Math.round(n * 100);
}

function priceKey(n: number | null): number | null {
  return n == null ? null : Math.round(n * 10_000);
}

function optionsMatch(a: RobbyIdea["options"], b: RobbyIdea["options"]): boolean {
  if (a == null || b == null) return a == null && b == null;
  return (
    a.structure === b.structure &&
    a.expiration === b.expiration &&
    a.contracts === b.contracts &&
    priceKey(a.strike) === priceKey(b.strike) &&
    cents(a.premium_usd) === cents(b.premium_usd) &&
    cents(a.max_loss_usd) === cents(b.max_loss_usd) &&
    priceKey(a.breakeven) === priceKey(b.breakeven)
  );
}

export function echoesMatch(a: OrderEcho, b: OrderEcho): boolean {
  return (
    a.ticker === b.ticker &&
    a.account === b.account &&
    a.call === b.call &&
    a.side === b.side &&
    cents(a.amount_usd) === cents(b.amount_usd) &&
    a.order_type === b.order_type &&
    priceKey(a.limit_price) === priceKey(b.limit_price) &&
    optionsMatch(a.options, b.options) &&
    a.thesis === b.thesis &&
    (a.risks ?? "") === (b.risks ?? "") &&
    shareKey(a.qty) === shareKey(b.qty) &&
    moneyKey(a.notional) === moneyKey(b.notional) &&
    (a.occ_symbol ?? null) === (b.occ_symbol ?? null) &&
    (a.contracts ?? null) === (b.contracts ?? null) &&
    (a.time_in_force ?? null) === (b.time_in_force ?? null)
  );
}

function shareKey(n: number | null): number | null {
  return n == null ? null : Math.round(n * 1e6);
}

function moneyKey(n: number | null): number | null {
  return n == null ? null : Math.round(n * 100);
}

export function approveIdea(idea: RobbyIdea, echo: OrderEcho, actor: string, now: Date): DecideResult {
  if (idea.status === "expired" || isPastExpiry(idea, now)) return { ok: false, error: "expired" };
  if (idea.status !== "pending") return { ok: false, error: "not_pending" };
  if (idea.account !== "alpaca_paper" && idea.account !== "alpaca_paper_2k" && idea.account !== "alpaca_paper_1k") return { ok: false, error: "advice_only" };
  if (!canApprove(idea, now)) return { ok: false, error: "not_executable" };
  const current = orderEcho(idea);
  if (!current || !echoesMatch(current, echo)) return { ok: false, error: "order_mismatch" };
  const iso = now.toISOString();
  return {
    ok: true,
    idea: {
      ...idea,
      status: "approved",
      approved_by: actor,
      approved_at: iso,
      updated_at: iso,
      approval: orderSnapshot(idea),
    },
  };
}

export function rejectIdea(idea: RobbyIdea, actor: string, now: Date): DecideResult {
  if (idea.status === "expired" || isPastExpiry(idea, now)) return { ok: false, error: "expired" };
  if (idea.status !== "pending") return { ok: false, error: "not_pending" };
  const iso = now.toISOString();
  return {
    ok: true,
    idea: {
      ...idea,
      status: "rejected",
      rejected_by: actor,
      rejected_at: iso,
      updated_at: iso,
      approval: orderSnapshot(idea),
    },
  };
}

export function reportResult(idea: RobbyIdea, result: ResultBody, now: Date): DecideResult {
  if (idea.status === "expired" || isPastExpiry(idea, now)) return { ok: false, error: "expired" };
  if (idea.status !== "approved") return { ok: false, error: "not_approved" };
  const iso = now.toISOString();
  if (result.status === "executed") {
    return {
      ok: true,
      idea: {
        ...idea,
        status: "executed",
        fill_price: Math.round(result.fill_price * 10_000) / 10_000,
        executed_at: iso,
        reported_at: iso,
        failure_reason: null,
        updated_at: iso,
      },
    };
  }
  return {
    ok: true,
    idea: {
      ...idea,
      status: "failed",
      failure_reason: result.reason,
      reported_at: iso,
      fill_price: null,
      executed_at: null,
      updated_at: iso,
    },
  };
}

export function decideMessage(error: DecideError): string {
  switch (error) {
    case "advice_only":
      return "Individual account ideas are advice only";
    case "order_mismatch":
      return "The idea changed. Review the order and confirm again.";
    case "expired":
      return "This idea expired at the end of the trading day.";
    case "not_executable":
      return "This idea is not an order that can be approved.";
    case "not_pending":
      return "This idea is no longer pending.";
    case "not_approved":
      return "Only an approved idea can be marked executed or failed.";
  }
}

export function decideStatus(error: DecideError): number {
  if (error === "advice_only") return 403;
  return 409;
}
