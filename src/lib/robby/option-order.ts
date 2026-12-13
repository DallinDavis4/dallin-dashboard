import type { RobbyIdea } from "./types";

/** The long option a confirm tap would buy to open. Always a limit order at the idea's premium. */
export interface OptionTicket {
  symbol: string;
  qty: number;
  limit_price: number;
  label: string;
}

const OPTION_ROOT = /^[A-Z]{1,5}$/;

/** OCC contract symbol, for example AAPL261218C00200000. */
export function occSymbol(ticker: string, expiration: string, kind: "C" | "P", strike: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiration);
  if (!m || !OPTION_ROOT.test(ticker)) return null;
  const strikeThousandths = Math.round(strike * 1000);
  if (!Number.isInteger(strikeThousandths) || strikeThousandths <= 0 || strikeThousandths > 99_999_999) return null;
  return `${ticker}${m[1].slice(2)}${m[2]}${m[3]}${kind}${String(strikeThousandths).padStart(8, "0")}`;
}

/** Null when this idea cannot be bought as an option: only MCP long calls and puts to open. */
export function optionTicket(idea: Pick<RobbyIdea, "ticker" | "account" | "instrument" | "call" | "options">): OptionTicket | null {
  const o = idea.options;
  if (idea.account !== "mcp" || idea.instrument !== "option" || !o || idea.call !== "buy") return null;
  const symbol = occSymbol(idea.ticker, o.expiration, o.structure === "long_call" ? "C" : "P", o.strike);
  if (!symbol || o.contracts < 1 || !Number.isInteger(o.contracts)) return null;
  const limit = Math.round((o.premium_usd / o.contracts / 100) * 100) / 100;
  if (limit <= 0) return null;
  const name = o.structure === "long_call" ? "call" : "put";
  return {
    symbol,
    qty: o.contracts,
    limit_price: limit,
    label: `Buy ${o.contracts} ${idea.ticker} $${o.strike} ${name}${o.contracts === 1 ? "" : "s"} exp ${o.expiration} at ${limit.toFixed(2)} limit`,
  };
}
