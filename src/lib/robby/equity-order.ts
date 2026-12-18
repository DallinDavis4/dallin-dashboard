import type { OrderEcho, RobbyIdea } from "./types";

/** The exact equity order a confirm tap would send. Dollars for market, shares for limit. */
export interface EquityTicket {
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
}

const EQUITY_SYMBOL = /^[A-Z]{1,5}([.][A-Z])?$/;

function shares(amount: number, limit: number): number {
  const raw = amount / limit;
  const qty = Math.floor(raw * 1e6) / 1e6;
  return qty;
}

/** Null when this idea must not be sent to Alpaca. */
export function equityTicket(idea: Pick<RobbyIdea, "ticker" | "account" | "instrument" | "call" | "side" | "amount_usd" | "order_type" | "limit_price" | "options">): EquityTicket | null {
  if ((idea.account !== "alpaca_paper" && idea.account !== "alpaca_paper_2k" && idea.account !== "alpaca_paper_1k") || idea.instrument !== "equity" || idea.options) return null;
  if (idea.side == null || idea.amount_usd == null || idea.order_type == null) return null;
  if (idea.order_type !== "market" && idea.order_type !== "limit") return null;
  if (idea.call !== "buy" && idea.call !== "sell" && idea.call !== "trim") return null;
  if (!EQUITY_SYMBOL.test(idea.ticker)) return null;
  const side = idea.call === "buy" ? "buy" : "sell";
  if (idea.order_type === "market") {
    if (idea.limit_price != null) return null;
    return { symbol: idea.ticker, side, type: "market", qty: null, notional: idea.amount_usd, limit_price: null };
  }
  if (idea.limit_price == null || idea.limit_price <= 0) return null;
  const qty = shares(idea.amount_usd, idea.limit_price);
  if (qty <= 0) return null;
  return { symbol: idea.ticker, side, type: "limit", qty, notional: null, limit_price: idea.limit_price };
}

export function ticketsMatch(echo: Pick<OrderEcho, "qty" | "notional">, ticket: EquityTicket): boolean {
  const qty = (n: number | null) => (n == null ? null : Math.round(n * 1e6));
  const cents = (n: number | null) => (n == null ? null : Math.round(n * 100));
  return qty(echo.qty) === qty(ticket.qty) && cents(echo.notional) === cents(ticket.notional);
}

export interface BrokerFill {
  id: string;
  status: string;
  filled_avg_price: number | null;
}

const FAILED = new Set(["canceled", "cancelled", "expired", "rejected", "suspended"]);

/** Map an Alpaca order onto the approval. Does not call Alpaca. */
export function withBrokerResult<T extends RobbyIdea>(idea: T, fill: BrokerFill, now: Date): T {
  const iso = now.toISOString();
  const base = { ...idea, alpaca_order_id: fill.id, alpaca_status: fill.status, updated_at: iso, reported_at: iso };
  if (fill.status === "filled" && fill.filled_avg_price != null && fill.filled_avg_price > 0) {
    return { ...base, status: "executed", fill_price: fill.filled_avg_price, executed_at: iso, failure_reason: null };
  }
  if (FAILED.has(fill.status)) {
    return {
      ...base,
      status: "failed",
      failure_reason: `Alpaca ${fill.status}`.slice(0, 500),
      fill_price: null,
      executed_at: null,
    };
  }
  return { ...base, status: "approved" };
}
