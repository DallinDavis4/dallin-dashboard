import type { RobbyIdea } from "./types";

const PAIR = /^[A-Z]{2,10}\/USD$/;

export interface CryptoTicket {
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  estimated_usd: number;
}

/** Null unless this is an Alpaca-paper pair such as BTC/USD. Time in force is always gtc. */
export function cryptoTicket(
  idea: Pick<RobbyIdea, "ticker" | "account" | "instrument" | "call" | "amount_usd" | "order_type" | "limit_price" | "order_qty" | "options">,
): CryptoTicket | null {
  if ((idea.account !== "alpaca_paper" && idea.account !== "alpaca_paper_2k" && idea.account !== "alpaca_paper_1k") || idea.instrument !== "crypto" || idea.options) return null;
  if (!PAIR.test(idea.ticker)) return null;
  if (idea.call !== "buy" && idea.call !== "sell" && idea.call !== "trim") return null;
  if (idea.order_type == null) return null;
  const side = idea.call === "buy" ? "buy" : "sell";
  if (idea.order_type === "market") {
    if (idea.limit_price != null || idea.order_qty != null || idea.amount_usd == null) return null;
    return { symbol: idea.ticker, side, type: "market", qty: null, notional: idea.amount_usd, limit_price: null, estimated_usd: idea.amount_usd };
  }
  if (idea.limit_price == null || idea.order_qty == null || idea.order_qty <= 0) return null;
  const estimated = Math.round(idea.order_qty * idea.limit_price * 100) / 100;
  return {
    symbol: idea.ticker,
    side,
    type: "limit",
    qty: idea.order_qty,
    notional: null,
    limit_price: idea.limit_price,
    estimated_usd: estimated,
  };
}
