import { cryptoTicket } from "./crypto-order";
import { equityTicket } from "./equity-order";
import { optionTicket } from "./option-order";
import type { RobbyIdea } from "./types";

export interface TradeTicket {
  instrument: "equity" | "option" | "crypto";
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  time_in_force: "day" | "gtc";
  estimated_usd: number;
  contracts: number | null;
  premium_usd: number | null;
}

/** The exact order a confirm tap would send. Null for advice accounts and for incomplete ideas. */
export function tradeTicket(idea: RobbyIdea): TradeTicket | null {
  if (idea.account !== "alpaca_paper" && idea.account !== "alpaca_paper_2k" && idea.account !== "alpaca_paper_1k") return null;
  const option = optionTicket(idea);
  if (option) {
    return {
      instrument: "option",
      symbol: option.symbol,
      side: option.side,
      type: "limit",
      qty: option.qty,
      notional: null,
      limit_price: option.limit_price,
      time_in_force: "day",
      estimated_usd: option.premium_usd,
      contracts: option.qty,
      premium_usd: option.premium_usd,
    };
  }
  const crypto = cryptoTicket(idea);
  if (crypto) {
    return {
      instrument: "crypto",
      symbol: crypto.symbol,
      side: crypto.side,
      type: crypto.type,
      qty: crypto.qty,
      notional: crypto.notional,
      limit_price: crypto.limit_price,
      time_in_force: "gtc",
      estimated_usd: crypto.estimated_usd,
      contracts: null,
      premium_usd: null,
    };
  }
  const equity = equityTicket(idea);
  if (!equity) return null;
  const estimated = equity.notional ?? (equity.qty ?? 0) * (equity.limit_price ?? 0);
  return {
    instrument: "equity",
    symbol: equity.symbol,
    side: equity.side,
    type: equity.type,
    qty: equity.qty,
    notional: equity.notional,
    limit_price: equity.limit_price,
    time_in_force: "day",
    estimated_usd: Math.round(estimated * 100) / 100,
    contracts: null,
    premium_usd: null,
  };
}
