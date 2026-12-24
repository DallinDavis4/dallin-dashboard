import { robbyAccountForSlot, SLOT_LABEL, type AlpacaSlot, type PaperLedger } from "@/lib/alpaca-accounts";
import { callHeadline } from "./format";
import { parseOcc } from "./occ";
import type { StrategyGroup } from "./defined-risk";
import type { RobbyAccount, RobbyIdea } from "./types";

export type ChatDesk = { desk: "advice" } | { desk: "alpaca"; slot: AlpacaSlot; account: PaperLedger };

export interface ChatBookPosition {
  symbol: string;
  qty: number;
  side: string;
  avg_entry_price: number;
  current_price: number;
  market_value: number;
  unrealized_pl: number;
}

export interface ChatBookOrder {
  id: string;
  symbol: string;
  side: string;
  type: string;
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  stop_price: number | null;
  status: string;
  legs?: ChatBookOrder[];
}

export interface ChatAlpacaBook {
  connected: boolean;
  message?: string;
  mode?: "paper" | "live";
  equity?: number;
  cash?: number;
  buying_power?: number;
  trading_blocked?: boolean;
  positions?: ChatBookPosition[];
  orders?: ChatBookOrder[];
  strategies?: StrategyGroup[];
}

const OPEN_ORDER = new Set(["new", "accepted", "pending_new", "partially_filled", "held", "accepted_for_bidding", "pending_replace"]);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Full option expiration, for example Feb 19, 2027. Leaves unknown values unchanged. */
export function fullExpiration(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const stamp = new Date(Date.UTC(year, month - 1, day));
  if (stamp.getUTCFullYear() !== year || stamp.getUTCMonth() !== month - 1 || stamp.getUTCDate() !== day) return isoDate;
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/**
 * Chat desk from the POST body. A missing desk stays on the advice tab so older clients keep working.
 * Alpaca chat must name the selected paper book.
 */
export function parseChatDesk(input: { desk?: unknown; account?: unknown }): { ok: true; value: ChatDesk } | { ok: false; error: string } {
  const desk = input.desk == null || input.desk === "" ? "advice" : input.desk;
  if (desk !== "advice" && desk !== "alpaca") return { ok: false, error: "desk must be advice or alpaca" };
  if (desk === "advice") return { ok: true, value: { desk: "advice" } };
  const slot = input.account == null || input.account === "" ? "100k" : input.account;
  if (slot !== "100k" && slot !== "1k") return { ok: false, error: "account must be 100k or 1k" };
  return { ok: true, value: { desk: "alpaca", slot, account: robbyAccountForSlot(slot) } };
}

/** Accounts this chat may save. Alpaca chat is locked to the selected paper book. */
export function allowedIdeaAccounts(desk: ChatDesk): readonly RobbyAccount[] {
  if (desk.desk === "alpaca") return [desk.account];
  return ["mcp", "individual", "alpaca_paper", "alpaca_paper_1k"];
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

function describeOption(symbol: string): string {
  const occ = parseOcc(symbol);
  if (!occ) return symbol;
  const right = occ.kind === "C" ? "Call" : "Put";
  return `${symbol} · ${occ.underlying} ${occ.strike} ${right} · exp ${fullExpiration(occ.expiration)}`;
}

function isOpenOrder(order: ChatBookOrder): boolean {
  return OPEN_ORDER.has(order.status);
}

function orderLine(order: ChatBookOrder): string {
  const size = order.qty != null ? String(order.qty) : order.notional != null ? money(order.notional) : "";
  const limit = order.limit_price != null ? ` limit ${order.limit_price}` : "";
  const stop = order.stop_price != null ? ` stop ${order.stop_price}` : "";
  const symbol = parseOcc(order.symbol) ? describeOption(order.symbol) : order.symbol;
  return `${order.side} ${size} ${symbol} ${order.type}${limit}${stop} · ${order.status}`.replace(/\s+/g, " ").trim();
}

function ideaExpiration(idea: RobbyIdea): string {
  if (idea.options?.expiration) return ` · exp ${fullExpiration(idea.options.expiration)}`;
  if (idea.occ_symbol) {
    const occ = parseOcc(idea.occ_symbol);
    if (occ) return ` · exp ${fullExpiration(occ.expiration)}`;
  }
  return "";
}

/** Live selected Alpaca paper book, for grounding chat on the Alpaca tab. */
export function alpacaBookContext(desk: Extract<ChatDesk, { desk: "alpaca" }>, book: ChatAlpacaBook, ideas: RobbyIdea[]): string {
  const lines: string[] = [];
  lines.push(
    `Live Alpaca paper book for the ${SLOT_LABEL[desk.slot]} account (${desk.account}). This is the book selected on the Alpaca tab, read from the broker just now.`,
  );
  lines.push("MCP and Individual holdings are out of scope for this conversation. Do not mix them into this paper book.");
  if (!book.connected) {
    lines.push(book.message?.trim() || `${SLOT_LABEL[desk.slot]} paper account is not connected.`);
  } else {
    lines.push(
      [
        `mode ${book.mode ?? "paper"}`,
        `equity ${money(book.equity ?? 0)}`,
        `cash ${money(book.cash ?? 0)}`,
        `buying power ${money(book.buying_power ?? 0)}`,
        book.trading_blocked ? "trading blocked" : "trading open",
      ].join(" · "),
    );

    const positions = book.positions ?? [];
    const stocks = positions.filter((position) => !parseOcc(position.symbol) && !position.symbol.includes("/"));
    const crypto = positions.filter((position) => position.symbol.includes("/"));
    const options = positions.filter((position) => parseOcc(position.symbol));

    lines.push("Open stock positions:");
    if (stocks.length === 0) lines.push("  none");
    for (const position of stocks) {
      lines.push(
        `  ${position.symbol} ${position.side} qty ${position.qty} · avg ${money(position.avg_entry_price)} · last ${money(position.current_price)} · value ${money(position.market_value)} · P&L ${money(position.unrealized_pl)}`,
      );
    }

    lines.push("Open crypto positions:");
    if (crypto.length === 0) lines.push("  none");
    for (const position of crypto) {
      lines.push(
        `  ${position.symbol} ${position.side} qty ${position.qty} · avg ${money(position.avg_entry_price)} · last ${money(position.current_price)} · value ${money(position.market_value)} · P&L ${money(position.unrealized_pl)}`,
      );
    }

    lines.push("Open option positions:");
    if (options.length === 0) lines.push("  none");
    for (const position of options) {
      lines.push(
        `  ${describeOption(position.symbol)} · ${position.side} qty ${position.qty} · avg ${money(position.avg_entry_price)} · last ${money(position.current_price)} · value ${money(position.market_value)} · P&L ${money(position.unrealized_pl)}`,
      );
    }

    const strategies = book.strategies ?? [];
    lines.push("Grouped multi-leg spreads:");
    if (strategies.length === 0) lines.push("  none");
    for (const group of strategies) {
      const profit = group.max_profit_usd == null ? "unlimited" : money(group.max_profit_usd);
      const loss = group.max_loss_usd == null ? "unknown" : money(group.max_loss_usd);
      lines.push(`  ${group.label} ${group.underlying} · max loss ${loss} · max profit ${profit} · value ${money(group.market_value_usd)} · P&L ${money(group.unrealized_pl_usd)}`);
      for (const leg of group.legs) {
        const exp = leg.expiration ? ` · exp ${fullExpiration(leg.expiration)}` : "";
        const strike = leg.strike == null ? "" : ` ${leg.strike}`;
        lines.push(`    ${leg.side} ${leg.qty} ${leg.symbol}${strike} ${leg.right}${exp}`);
      }
    }

    const openOrders = (book.orders ?? []).filter(isOpenOrder);
    lines.push("Open orders:");
    if (openOrders.length === 0) lines.push("  none");
    for (const order of openOrders) {
      lines.push(`  ${orderLine(order)}`);
      for (const leg of order.legs ?? []) lines.push(`    leg ${orderLine(leg)}`);
    }
  }

  const paperIdeas = ideas.filter((idea) => idea.account === desk.account).slice(0, 30);
  lines.push(`Recent Paper Ideas on ${desk.account}:`);
  if (paperIdeas.length === 0) lines.push("  none");
  for (const idea of paperIdeas) {
    const extra = [
      idea.status,
      idea.account,
      callHeadline(idea),
      idea.order_type ?? "",
      idea.limit_price != null ? `limit ${idea.limit_price}` : "",
      idea.fill_price != null ? `fill ${idea.fill_price}` : "",
      idea.failure_reason ? `failed: ${idea.failure_reason}` : "",
    ]
      .filter(Boolean)
      .join(" | ");
    lines.push(`  ${extra}${ideaExpiration(idea)}`);
    lines.push(`    thesis: ${idea.thesis.slice(0, 400)}`);
  }

  const text = lines.join("\n");
  return text.length > 12_000 ? `${text.slice(0, 12_000)}\n…truncated` : text;
}
