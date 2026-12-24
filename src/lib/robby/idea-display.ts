import { strategyLabel } from "./defined-risk";
import { describeEquity } from "./equity-stop";
import { usd } from "./format";
import type { OptionsStructure, RobbyCall, RobbyIdea, RobbyStatus } from "./types";

export type PaperIdeaGroup = "ideas" | "working" | "filled" | "closed";

export interface PaperIdeaCounts {
  ideas: number;
  working: number;
  filled: number;
  closed: number;
}

const CLOSED: ReadonlySet<RobbyStatus> = new Set(["rejected", "failed", "expired"]);

/** Pending proposals stay ideas. Approved orders are working. Filled, then the rest. */
export function paperIdeaGroup(idea: Pick<RobbyIdea, "status">): PaperIdeaGroup {
  if (idea.status === "pending") return "ideas";
  if (idea.status === "approved") return "working";
  if (idea.status === "executed") return "filled";
  return "closed";
}

export function groupPaperIdeas(ideas: RobbyIdea[]): Record<PaperIdeaGroup, RobbyIdea[]> {
  const groups: Record<PaperIdeaGroup, RobbyIdea[]> = { ideas: [], working: [], filled: [], closed: [] };
  for (const idea of ideas) groups[paperIdeaGroup(idea)].push(idea);
  return groups;
}

export function paperIdeaCounts(ideas: RobbyIdea[]): PaperIdeaCounts {
  const groups = groupPaperIdeas(ideas);
  return {
    ideas: groups.ideas.length,
    working: groups.working.length,
    filled: groups.filled.length,
    closed: groups.closed.length,
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Compact header counts, for example "2 ideas · 1 working · 3 filled". */
export function paperIdeaCountSummary(counts: PaperIdeaCounts): string {
  const parts = [plural(counts.ideas, "idea", "ideas")];
  if (counts.working > 0) parts.push(plural(counts.working, "working", "working"));
  if (counts.filled > 0) parts.push(plural(counts.filled, "filled", "filled"));
  if (counts.closed > 0) parts.push(plural(counts.closed, "closed", "closed"));
  return parts.join(" · ");
}

export function actionWord(call: RobbyCall): string {
  if (call === "buy") return "Buy";
  if (call === "sell") return "Sell";
  if (call === "trim") return "Trim";
  if (call === "wait") return "Wait";
  return "Skip";
}

export function statusBadge(idea: Pick<RobbyIdea, "status" | "source">): string {
  if (idea.status === "pending") return "Idea";
  if (idea.status === "approved") return "Working";
  if (idea.status === "executed") return "Filled";
  if (idea.status === "rejected") return "Rejected";
  if (idea.status === "failed") return "Failed";
  return "Expired";
}

/** Who moved this idea off the pending list. */
export function actionedBy(idea: Pick<RobbyIdea, "status" | "source" | "approved_by">): string | null {
  if (idea.status === "pending") return null;
  if (idea.source === "auto" || idea.approved_by === "robby") return "Robby placed this";
  if (idea.status === "rejected") return "You rejected this";
  if (idea.status === "approved" || idea.status === "executed" || idea.status === "failed") return "You approved this";
  return null;
}

export function formatExpiry(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return isoDate;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(dt);
}

export function formatStrike(strike: number): string {
  return Number.isInteger(strike) ? `$${strike}` : `$${strike.toFixed(2)}`;
}

function titleCase(label: string): string {
  return label.replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

/** Human option line, for example "Feb 19, 2027 $155/$160 Bull Call Spread". */
export function optionHeadline(options: OptionsStructure): string {
  const strategy = titleCase(strategyLabel(options.structure, options.legs));
  if (options.legs && options.legs.length > 0) {
    const expirations = [...new Set(options.legs.map((leg) => leg.expiration))].sort();
    const strikes = [...new Set(options.legs.map((leg) => leg.strike))].sort((a, b) => a - b);
    const exp = expirations.map(formatExpiry).join(" / ");
    const strikeText = strikes.map(formatStrike).join("/");
    return `${exp} ${strikeText} ${strategy}`;
  }
  return `${formatExpiry(options.expiration)} ${formatStrike(options.strike)} ${strategy}`;
}

export function sizeLine(idea: Pick<RobbyIdea, "instrument" | "ticker" | "contracts" | "order_qty" | "amount_usd" | "options">): string | null {
  const bits: string[] = [];
  const contracts = idea.contracts ?? idea.options?.contracts ?? null;
  if (idea.instrument === "option" && contracts != null) {
    bits.push(`${contracts} contract${contracts === 1 ? "" : "s"}`);
  } else if (idea.order_qty != null) {
    bits.push(idea.instrument === "crypto" ? `${idea.order_qty} ${idea.ticker}` : `${idea.order_qty} share${idea.order_qty === 1 ? "" : "s"}`);
  }
  if (idea.amount_usd != null) bits.push(usd(idea.amount_usd));
  return bits.length > 0 ? bits.join(" · ") : null;
}

export function priceLine(
  idea: Pick<RobbyIdea, "status" | "fill_price" | "order_type" | "limit_price" | "equity_order" | "options" | "instrument">,
): string | null {
  if (idea.status === "executed" && idea.fill_price != null) return `Filled at ${usd(idea.fill_price)}`;
  if (idea.equity_order) return describeEquity(idea.equity_order, idea.limit_price);
  if (idea.instrument === "option" || idea.options) {
    const limit = idea.limit_price ?? idea.options?.net_limit ?? null;
    if (limit != null) return `Limit ${usd(Math.abs(limit))} per share`;
  }
  if (idea.order_type === "limit") return idea.limit_price == null ? "Limit order" : `Limit ${usd(idea.limit_price)}`;
  if (idea.order_type === "market") return "Market order";
  if (idea.order_type) return idea.order_type.replaceAll("_", " ");
  return null;
}

export function ideaTimestamp(idea: Pick<RobbyIdea, "status" | "created_at" | "approved_at" | "executed_at" | "rejected_at" | "updated_at">): string {
  if (idea.status === "executed" && idea.executed_at) return idea.executed_at;
  if ((idea.status === "approved" || idea.status === "failed") && idea.approved_at) return idea.approved_at;
  if (idea.status === "rejected" && idea.rejected_at) return idea.rejected_at;
  if (idea.status === "expired") return idea.updated_at;
  return idea.created_at;
}

export function relativeTime(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function localStamp(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function isClosedStatus(status: RobbyStatus): boolean {
  return CLOSED.has(status);
}
