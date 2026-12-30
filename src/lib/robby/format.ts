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

/** A Robinhood snapshot older than this is shown as out of date. */
export const SNAPSHOT_STALE_MS = 24 * 60 * 60 * 1000;

/**
 * How old the Robinhood figures are. The dashboard cannot read Robinhood itself;
 * it only shows the last snapshot Robby posted, so the card has to say when that was.
 */
export function snapshotFreshness(asOf: string | null | undefined, now: Date): { label: string; stale: boolean } | null {
  if (!asOf) return null;
  const at = new Date(asOf);
  if (Number.isNaN(at.getTime())) return null;
  const age = now.getTime() - at.getTime();
  const date = at.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
  return { label: `As of ${date}`, stale: age > SNAPSHOT_STALE_MS };
}
