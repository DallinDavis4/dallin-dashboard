import type { RobbyAccount } from "./types";

/** Last four digits only. The full account numbers never live in this repo. */
export const ACCOUNTS = {
  alpaca_paper: { id: "alpaca_paper", label: "Alpaca paper", mask: "", tradable: true },
  mcp: { id: "mcp", label: "MCP", mask: "6077", tradable: false },
  individual: { id: "individual", label: "Individual", mask: "7167", tradable: false },
} as const;

/**
 * Standing rule for where an idea is allowed to appear.
 * alpaca_paper is the Alpaca tab. mcp and individual are the Robinhood tab.
 * POST and PATCH /api/robby/v1/ideas both reject a Robinhood account when the idea is Alpaca-related.
 */
export type TradingTab = "alpaca" | "robinhood";

export const TAB_FOR_ACCOUNT = {
  alpaca_paper: "alpaca",
  mcp: "robinhood",
  individual: "robinhood",
} as const satisfies Record<RobbyAccount, TradingTab>;

/** A crypto pair the Alpaca paper book trades, such as BTC/USD. */
const CRYPTO_PAIR = /^[A-Z]{2,10}\/USD$/;

/** Thesis and risks are the text labels. A mention of either word marks the idea Alpaca-related. */
const ALPACA_MENTION = /paper|alpaca/i;

export interface IdeaPlacement {
  account: RobbyAccount;
  ticker: string;
  occ_symbol?: string | null;
  thesis?: string | null;
  risks?: string | null;
}

export function tabForAccount(account: RobbyAccount): TradingTab {
  return TAB_FOR_ACCOUNT[account];
}

/**
 * Why this idea cannot be stored on mcp or individual.
 * Null when the account is already alpaca_paper, or when a Robinhood idea has no Alpaca signal.
 */
export function alpacaOnRobinhoodReason(input: IdeaPlacement): string | null {
  if (tabForAccount(input.account) === "alpaca") return null;
  const signals: string[] = [];
  if (input.occ_symbol?.trim()) signals.push("an OCC symbol");
  if (CRYPTO_PAIR.test(input.ticker.trim().toUpperCase())) signals.push("a crypto pair such as BTC/USD");
  const labels = `${input.thesis ?? ""}\n${input.risks ?? ""}`;
  if (ALPACA_MENTION.test(labels)) signals.push("thesis or risks that mention paper or Alpaca");
  if (signals.length === 0) return null;
  return `This idea is Alpaca-related (${signals.join("; ")}). Use account alpaca_paper.`;
}

/** Alpaca tab for alpaca_paper and for any Alpaca-related idea. Robinhood tab only for the rest. */
export function tabForIdea(input: IdeaPlacement): TradingTab {
  if (tabForAccount(input.account) === "alpaca" || alpacaOnRobinhoodReason(input)) return "alpaca";
  return "robinhood";
}

export function ideaOnTab(input: IdeaPlacement, tab: TradingTab): boolean {
  return tabForIdea(input) === tab;
}

export function accountLabel(account: RobbyAccount): string {
  const row = ACCOUNTS[account];
  return row.mask ? `${row.label} ····${row.mask}` : row.label;
}

export function accountTradable(account: RobbyAccount): boolean {
  return ACCOUNTS[account].tradable;
}
