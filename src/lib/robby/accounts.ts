import type { RobbyAccount } from "./types";

/** Last four digits only. The full account numbers never live in this repo. */
export const ACCOUNTS = {
  alpaca_paper: { id: "alpaca_paper", label: "Alpaca paper", mask: "", tradable: true },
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
