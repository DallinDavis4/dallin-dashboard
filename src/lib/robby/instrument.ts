import type { OptionsStructure } from "./types";

export type Instrument = "equity" | "option" | "crypto";

/** Coins that must not be sent through the equity order API. */
const COINS = new Set([
  "BTC",
  "ETH",
  "SOL",
  "DOGE",
  "XRP",
  "ADA",
  "AVAX",
  "DOT",
  "BCH",
  "SHIB",
  "PEPE",
  "BNB",
  "TRX",
  "TON",
  "NEAR",
  "ATOM",
  "FIL",
  "APT",
  "ARB",
  "OP",
  "SUI",
  "INJ",
  "TIA",
  "SEI",
  "WIF",
  "BONK",
  "LTC",
]);

export function isCryptoTicker(ticker: string): boolean {
  const symbol = ticker.toUpperCase();
  if (symbol.includes("/") || symbol.includes("-")) return true;
  if (/(USD|USDT)$/.test(symbol) && symbol.length > 4) return true;
  return COINS.has(symbol);
}

/** Options and crypto are never equity orders, even if the caller says otherwise. */
export function classifyInstrument(
  ticker: string,
  options: OptionsStructure | null | undefined,
  explicit?: string | null,
): Instrument {
  if (options || explicit === "option") return "option";
  if (explicit === "crypto" || isCryptoTicker(ticker)) return "crypto";
  return "equity";
}
