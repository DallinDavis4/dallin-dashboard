import { occMatches, parseOcc } from "./occ";
import type { RobbyIdea } from "./types";

/** A defined-risk option: buy to open, or sell to close. Limit orders only. */
export interface OptionTicket {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  limit_price: number;
  premium_usd: number;
  label: string;
}

const OPTION_ROOT = /^[A-Z]{1,6}$/;

/** OCC contract symbol, for example CSCO270416C00110000. */
export function occSymbol(ticker: string, expiration: string, kind: "C" | "P", strike: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiration);
  if (!m || !OPTION_ROOT.test(ticker)) return null;
  const strikeThousandths = Math.round(strike * 1000);
  if (!Number.isInteger(strikeThousandths) || strikeThousandths <= 0 || strikeThousandths > 99_999_999) return null;
  return `${ticker}${m[1].slice(2)}${m[2]}${m[3]}${kind}${String(strikeThousandths).padStart(8, "0")}`;
}

/** Null unless this is an Alpaca-paper long call or put with an OCC symbol that matches the terms. */
export function optionTicket(
  idea: Pick<RobbyIdea, "ticker" | "account" | "instrument" | "call" | "side" | "options" | "occ_symbol" | "contracts" | "limit_price" | "order_type">,
): OptionTicket | null {
  const o = idea.options;
  if ((idea.account !== "alpaca_paper" && idea.account !== "alpaca_paper_2k" && idea.account !== "alpaca_paper_1k") || idea.instrument !== "option" || !o) return null;
  if (o.structure !== "long_call" && o.structure !== "long_put") return null;
  if (o.legs && o.legs.length > 0) return null;
  if (idea.call !== "buy" && idea.call !== "sell" && idea.call !== "trim") return null;
  if (idea.order_type != null && idea.order_type !== "limit") return null;
  const contracts = idea.contracts ?? o.contracts;
  if (!Number.isInteger(contracts) || contracts < 1) return null;
  const kind = o.structure === "long_call" ? "C" : "P";
  const derived = occSymbol(idea.ticker, o.expiration, kind, o.strike);
  const symbol = (idea.occ_symbol ?? derived)?.toUpperCase() ?? null;
  if (!symbol || !derived || symbol !== derived) return null;
  if (!parseOcc(symbol) || !occMatches({ symbol, underlying: idea.ticker, expiration: o.expiration, strike: o.strike, structure: o.structure })) {
    return null;
  }
  const limit = idea.limit_price ?? Math.round((o.premium_usd / contracts / 100) * 100) / 100;
  if (limit <= 0) return null;
  const premium = Math.round(limit * 100 * contracts * 100) / 100;
  if (Math.abs(premium - o.premium_usd) > 0.05 && idea.limit_price != null) return null;
  const side = idea.call === "buy" ? "buy" : "sell";
  const name = o.structure === "long_call" ? "call" : "put";
  const verb = side === "buy" ? "Buy to open" : "Sell to close";
  return {
    symbol,
    side,
    qty: contracts,
    limit_price: limit,
    premium_usd: premium,
    label: `${verb} ${contracts} ${idea.ticker} $${o.strike} ${name}${contracts === 1 ? "" : "s"} exp ${o.expiration} at ${limit.toFixed(2)} limit`,
  };
}
