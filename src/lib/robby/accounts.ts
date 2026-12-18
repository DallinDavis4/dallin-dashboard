import { isPaperLedger } from "@/lib/alpaca-accounts";
import type { RobbyAccount } from "./types";

/** Last four digits only. The full account numbers never live in this repo. */
export const ACCOUNTS = {
  alpaca_paper: { id: "alpaca_paper", label: "Alpaca $100k", mask: "", tradable: true },
  alpaca_paper_1k: { id: "alpaca_paper_1k", label: "Alpaca $1k", mask: "", tradable: true },
  mcp: { id: "mcp", label: "MCP", mask: "6077", tradable: false },
  individual: { id: "individual", label: "Individual", mask: "7167", tradable: false },
} as const;

export function accountLabel(account: RobbyAccount): string {
  const row = ACCOUNTS[account];
  return row.mask ? `${row.label} ····${row.mask}` : row.label;
}

export function accountTradable(account: RobbyAccount): boolean {
  return ACCOUNTS[account].tradable;
}

/** True for the $100k and $1k Alpaca paper books. MCP and Individual stay advice. */
export function isAlpacaPaperAccount(account: RobbyAccount): boolean {
  return isPaperLedger(account);
}
