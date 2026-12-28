import { isPaperLedger } from "@/lib/alpaca-accounts";
import { ROBBY_ACCOUNTS, type ChatLine, type RobbyAccount } from "./types";

const ACCOUNT_ALIASES: Record<string, RobbyAccount> = {
  mcp: "mcp",
  individual: "individual",
  alpaca_paper: "alpaca_paper",
  alpaca_paper_1k: "alpaca_paper_1k",
  "100k": "alpaca_paper",
  "1k": "alpaca_paper_1k",
};

/** Map a posted account (or the $100k / $1k slot alias) onto a stored ledger id. */
export function normalizeMessageAccount(raw: unknown): RobbyAccount | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") return null;
  return ACCOUNT_ALIASES[raw] ?? null;
}

export function isMessageAccount(raw: unknown): raw is RobbyAccount {
  return typeof raw === "string" && (ROBBY_ACCOUNTS as readonly string[]).includes(raw);
}

/** General chat keeps untagged lines. Account posts belong on a trading tab. */
export function isGeneralChatLine(line: Pick<ChatLine, "kind" | "account">): boolean {
  return line.kind !== "weekly_recap" && line.account == null;
}

export function noteOnRobinhood(line: Pick<ChatLine, "account">): boolean {
  return line.account === "mcp" || line.account === "individual";
}

export function noteOnAlpaca(line: Pick<ChatLine, "account">, paperAccount: RobbyAccount): boolean {
  return isPaperLedger(paperAccount) && line.account === paperAccount;
}

/** Latest weekly recap for a tab. Untagged recaps stay on the Alpaca $100k book. */
export function weeklyForTab(
  lines: ChatLine[],
  tab: { lane: "advice" } | { lane: "paper"; paperAccount: RobbyAccount },
): ChatLine | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.kind !== "weekly_recap") continue;
    if (tab.lane === "advice") {
      if (noteOnRobinhood(line)) return line;
      continue;
    }
    if (line.account === tab.paperAccount) return line;
    if (line.account == null && tab.paperAccount === "alpaca_paper") return line;
  }
  return null;
}

export function notesForTab(
  lines: ChatLine[],
  tab: { lane: "advice" } | { lane: "paper"; paperAccount: RobbyAccount },
): ChatLine[] {
  return lines.filter((line) => {
    if (line.kind === "weekly_recap") return false;
    return tab.lane === "advice" ? noteOnRobinhood(line) : noteOnAlpaca(line, tab.paperAccount);
  });
}
