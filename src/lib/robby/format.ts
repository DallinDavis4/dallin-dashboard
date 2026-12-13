import { accountLabel } from "./accounts";
import type { RobbyIdea } from "./types";

export function usd(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** The one-line call Robby leads with. One call, not split by account. */
export function callHeadline(idea: Pick<RobbyIdea, "call" | "ticker" | "amount_usd">): string {
  const ticker = idea.ticker;
  if (idea.call === "wait") return `Call: Wait — ${ticker}`;
  if (idea.call === "skip") return `Call: Skip — ${ticker}`;
  const amount = idea.amount_usd == null ? "" : usd(idea.amount_usd);
  if (idea.call === "buy") return `Call: Buy — put ${amount} into ${ticker}`;
  if (idea.call === "sell") return `Call: Sell — take ${amount} from ${ticker}`;
  return `Call: Trim — take ${amount} from ${ticker}`;
}

export function ideaAccountLabel(idea: Pick<RobbyIdea, "account">): string {
  return accountLabel(idea.account);
}
