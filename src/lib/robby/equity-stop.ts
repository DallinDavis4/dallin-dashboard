import type { EquityOrderSpec } from "./types";

/**
 * Equity stops for the Alpaca paper API.
 *
 * Alpaca (orders docs, checked Dec 2026): a sell stop has to be at least $0.01
 * under the base price, and a buy stop at least $0.01 over it. For a bracket or
 * OTO the base is the entry limit when the entry is a limit, and it is also the
 * current market price. Bracket and OTO accept time_in_force day or gtc.
 * Trailing stops are standalone: trail_price or trail_percent, not both, and not
 * inside a bracket. Nested GET /v2/orders?nested=true puts child orders on legs.
 */

export const PAPER_EQUITY_URL = "https://paper-api.alpaca.markets";

const OPEN = new Set(["new", "accepted", "pending_new", "partially_filled", "held", "accepted_for_bidding", "pending_replace"]);

export function paperEquityBlock(mode: "paper" | "live", tradingBaseUrl: string): string | null {
  if (mode === "live") return "Stop, trailing, bracket, and OTO orders are paper only.";
  const base = tradingBaseUrl.trim().replace(/\/$/, "");
  if (base !== PAPER_EQUITY_URL) return "Stop, trailing, bracket, and OTO orders require the Alpaca paper API (https://paper-api.alpaca.markets).";
  return null;
}

export interface EquityAssessmentInput {
  side: "buy" | "sell";
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  order_class: "simple" | "bracket" | "oto";
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  stop_price: number | null;
  stop_limit_price: number | null;
  trail_price: number | null;
  trail_percent: number | null;
  take_profit: number | null;
  time_in_force: "day" | "gtc" | null;
}

export interface HeldShares {
  qty: number;
  market_value: number;
}

function money(n: number): number {
  return Math.round(n * 100) / 100;
}

function cents(n: number, field: string): string | null {
  if (!Number.isFinite(n) || !(n > 0) || n > 1_000_000) return `${field} must be a positive price.`;
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return `${field} is in dollars and cents.`;
  return null;
}

function gap(higher: number, lower: number): boolean {
  return money(higher - lower) >= 0.01;
}

function priceLabel(n: number): string {
  return `$${n.toFixed(2)}`;
}

export function describeEquity(spec: EquityOrderSpec, limit: number | null): string {
  const tif = spec.time_in_force === "gtc" ? "GTC" : "day";
  if (spec.order_class === "bracket") {
    return `Bracket ${spec.type} · stop ${priceLabel(spec.stop_price ?? 0)} · take profit ${priceLabel(spec.take_profit ?? 0)} · ${tif}`;
  }
  if (spec.order_class === "oto") {
    const stopLimit = spec.stop_limit_price != null ? ` / limit ${priceLabel(spec.stop_limit_price)}` : "";
    return `OTO ${spec.type} · stop ${priceLabel(spec.stop_price ?? 0)}${stopLimit} · ${tif}`;
  }
  if (spec.type === "trailing_stop") {
    const trail = spec.trail_percent != null ? `${spec.trail_percent}%` : priceLabel(spec.trail_price ?? 0);
    return `Trailing stop · trail ${trail} · ${tif}`;
  }
  if (spec.type === "stop_limit") {
    return `Stop limit · stop ${priceLabel(spec.stop_price ?? 0)} · limit ${priceLabel(limit ?? spec.stop_limit_price ?? 0)} · ${tif}`;
  }
  if (spec.type === "stop") return `Stop ${priceLabel(spec.stop_price ?? 0)} · ${tif}`;
  if (spec.type === "limit") return `Limit ${limit == null ? "" : priceLabel(limit)} · ${tif}`;
  return `Market · ${tif}`;
}

function specOf(input: EquityAssessmentInput, time_in_force: "day" | "gtc"): EquityOrderSpec {
  return {
    kind: "equity_order",
    type: input.type,
    order_class: input.order_class,
    time_in_force,
    stop_price: input.stop_price,
    stop_limit_price: input.stop_limit_price,
    trail_price: input.trail_price,
    trail_percent: input.trail_percent,
    take_profit: input.take_profit,
  };
}

/**
 * Accept an equity stop, bracket, or OTO, or explain why the stop is on the wrong side.
 * Does not call Alpaca. Plain market and limit orders stay on the existing planner.
 */
export function assessEquityOrder(
  input: EquityAssessmentInput,
  ctx: { price: number | null; cap: number; held: HeldShares | null },
):
  | { ok: true; spec: EquityOrderSpec; estimated: number; qty: number | null; notional: null; limit_price: number | null; time_in_force: "day" | "gtc" }
  | { ok: false; error: string } {
  const tif = input.time_in_force ?? "day";
  if (input.notional != null) return { ok: false, error: "Stops, brackets, and trailing stops need a share quantity. Dollar amounts stay on simple market orders." };
  if (input.qty == null || !(input.qty > 0) || input.qty > 100_000) return { ok: false, error: "qty is the number of shares, greater than 0." };
  if (input.order_class !== "simple" && input.type !== "market" && input.type !== "limit") {
    return { ok: false, error: "A bracket or OTO entry is a market or limit order. The stop is attached, not the entry type." };
  }
  if (input.order_class === "simple" && input.type === "market" && tif === "gtc") {
    return { ok: false, error: "A simple market order is a day order. A bracket or OTO can be day or gtc." };
  }
  if ((input.order_class === "bracket" || input.order_class === "oto") && input.side === "sell") {
    return { ok: false, error: "A sell bracket or OTO would open a short. Buy with a bracket, or sell to close with a stop, stop-limit, or trailing stop." };
  }

  const market = ctx.price;
  if (market == null || !(market > 0)) {
    return { ok: false, error: "Couldn't get a share price, so the stop side couldn't be checked." };
  }

  const prices: { field: string; value: number | null }[] = [
    { field: "limit_price", value: input.limit_price },
    { field: "stop_price", value: input.stop_price },
    { field: "stop_loss.limit_price", value: input.stop_limit_price },
    { field: "take_profit.limit_price", value: input.take_profit },
    { field: "trail_price", value: input.trail_price },
  ];
  for (const row of prices) {
    if (row.value == null) continue;
    const bad = cents(row.value, row.field);
    if (bad) return { ok: false, error: bad };
  }

  if (input.side === "buy" && market < 5) return { ok: false, error: "No equities under $5." };

  const classed = input.order_class === "bracket" || input.order_class === "oto";
  if (classed) {
    if (input.type === "limit" && input.limit_price == null) return { ok: false, error: "A limit entry needs a limit_price." };
    if (input.type === "market" && input.limit_price != null) return { ok: false, error: "A market entry cannot include a limit_price." };
    if (input.stop_price == null) return { ok: false, error: "A bracket or OTO needs stop_loss.stop_price. That is the hard stop." };
    if (input.order_class === "bracket" && input.take_profit == null) return { ok: false, error: "A bracket needs take_profit.limit_price and stop_loss.stop_price." };
    if (input.order_class === "oto" && input.take_profit != null) return { ok: false, error: "An OTO here is the entry plus a stop. Omit take_profit, or send order_class bracket." };
    if (input.trail_price != null || input.trail_percent != null) return { ok: false, error: "Alpaca does not attach a trailing stop to a bracket or OTO. Send the trailing stop as its own order." };
    const bases = input.type === "limit" && input.limit_price != null ? [market, input.limit_price] : [market];
    const stop = input.stop_price;
    for (const base of bases) {
      if (!gap(base, stop)) {
        const name = base === market ? "the current price" : "the limit";
        return { ok: false, error: `Stop ${priceLabel(stop)} is not below ${priceLabel(base)} (${name}). A buy's hard stop has to be at least $0.01 under that price.` };
      }
    }
    if (input.take_profit != null) {
      for (const base of bases) {
        if (!gap(input.take_profit, base)) {
          const name = base === market ? "the current price" : "the limit";
          return { ok: false, error: `Take-profit ${priceLabel(input.take_profit)} is not above ${priceLabel(base)} (${name}). It has to be at least $0.01 over that price, and above the stop.` };
        }
      }
      if (!gap(input.take_profit, stop)) {
        return { ok: false, error: `Take-profit ${priceLabel(input.take_profit)} has to be above the stop ${priceLabel(stop)}.` };
      }
    }
    if (input.stop_limit_price != null && input.stop_limit_price > stop) {
      return { ok: false, error: `The stop-limit ${priceLabel(input.stop_limit_price)} has to be at or below the stop ${priceLabel(stop)}, or the sell can miss.` };
    }
    const entry = input.type === "limit" ? input.limit_price! : market;
    const estimated = money(input.qty * entry);
    if (estimated > ctx.cap + 0.001) {
      return { ok: false, error: `That's about $${estimated.toFixed(0)}, over the $${ctx.cap.toFixed(0)} paper per-order limit.` };
    }
    return {
      ok: true,
      spec: specOf(input, tif),
      estimated,
      qty: input.qty,
      notional: null,
      limit_price: input.type === "limit" ? input.limit_price : null,
      time_in_force: tif,
    };
  }

  if (input.type === "stop" || input.type === "stop_limit") {
    if (input.stop_price == null) return { ok: false, error: "A stop order needs stop_price." };
    if (input.take_profit != null || input.order_class !== "simple") return { ok: false, error: "A standalone stop has no take-profit. Use order_class bracket for a target and a stop." };
    if (input.type === "stop" && input.limit_price != null) return { ok: false, error: "A stop order has stop_price and no limit. Use stop_limit for both." };
    if (input.type === "stop_limit" && input.limit_price == null) return { ok: false, error: "A stop-limit needs stop_price and limit_price." };
    if (input.trail_price != null || input.trail_percent != null) return { ok: false, error: "A stop order does not take trail_price or trail_percent." };
    const stop = input.stop_price;
    if (input.side === "sell") {
      if (!ctx.held || ctx.held.qty <= 0) return { ok: false, error: "No open long position. This sell would open a short." };
      if (input.qty > ctx.held.qty + 1e-8) return { ok: false, error: `Sell of ${input.qty} is larger than the long position of ${ctx.held.qty}.` };
      if (!gap(market, stop)) return { ok: false, error: `Stop ${priceLabel(stop)} is not below ${priceLabel(market)}. A sell stop has to be at least $0.01 under the current price.` };
      if (input.limit_price != null && input.limit_price > stop) {
        return { ok: false, error: `Limit ${priceLabel(input.limit_price)} is above the stop ${priceLabel(stop)}. On a sell stop-limit the limit has to be at or below the stop.` };
      }
    } else {
      if (!gap(stop, market)) return { ok: false, error: `Stop ${priceLabel(stop)} is not above ${priceLabel(market)}. A buy stop has to be at least $0.01 over the current price.` };
      if (stop < 5) return { ok: false, error: "No equities under $5." };
      if (input.limit_price != null && input.limit_price < stop) {
        return { ok: false, error: `Limit ${priceLabel(input.limit_price)} is below the stop ${priceLabel(stop)}. On a buy stop-limit the limit has to be at or above the stop.` };
      }
    }
    const pay = input.side === "buy" ? (input.limit_price ?? stop) : market;
    const estimated = money(input.qty * pay);
    if (estimated > ctx.cap + 0.001) return { ok: false, error: `That's about $${estimated.toFixed(0)}, over the $${ctx.cap.toFixed(0)} paper per-order limit.` };
    return {
      ok: true,
      spec: specOf({ ...input, stop_limit_price: input.type === "stop_limit" ? input.limit_price : null }, tif),
      estimated,
      qty: input.qty,
      notional: null,
      limit_price: input.type === "stop_limit" ? input.limit_price : null,
      time_in_force: tif,
    };
  }

  if (input.type === "trailing_stop") {
    if (input.trail_price != null && input.trail_percent != null) return { ok: false, error: "Send trail_price or trail_percent, not both." };
    if (input.trail_price == null && input.trail_percent == null) return { ok: false, error: "A trailing stop needs trail_price or trail_percent." };
    if (input.stop_price != null || input.limit_price != null || input.take_profit != null) {
      return { ok: false, error: "A trailing stop uses the trail only. Alpaca sets the stop from the high-water mark." };
    }
    if (input.trail_percent != null && (!(input.trail_percent > 0) || input.trail_percent > 100)) {
      return { ok: false, error: "trail_percent is a percent greater than 0 and at most 100." };
    }
    const distance = input.trail_price ?? market * ((input.trail_percent ?? 0) / 100);
    if (!(distance >= 0.01)) {
      return { ok: false, error: `The trail has to leave the stop at least $0.01 away from ${priceLabel(market)}.` };
    }
    if (input.side === "sell") {
      if (!ctx.held || ctx.held.qty <= 0) return { ok: false, error: "No open long position. This sell would open a short." };
      if (input.qty > ctx.held.qty + 1e-8) return { ok: false, error: `Sell of ${input.qty} is larger than the long position of ${ctx.held.qty}.` };
      if (market - distance <= 0) return { ok: false, error: `A trail of ${priceLabel(distance)} is wider than the ${priceLabel(market)} price.` };
    }
    const estimated = money(input.qty * (input.side === "buy" ? market + distance : market));
    if (estimated > ctx.cap + 0.001) return { ok: false, error: `That's about $${estimated.toFixed(0)}, over the $${ctx.cap.toFixed(0)} paper per-order limit.` };
    return {
      ok: true,
      spec: specOf(input, tif),
      estimated,
      qty: input.qty,
      notional: null,
      limit_price: null,
      time_in_force: tif,
    };
  }

  if (input.take_profit != null || input.stop_price != null || input.stop_limit_price != null) {
    return { ok: false, error: "Attach a stop with order_class bracket or oto, or set type to stop, stop_limit, or trailing_stop." };
  }
  return { ok: false, error: "This equity order is not a stop, stop-limit, trailing stop, bracket, or OTO." };
}

export function readEquityOrder(value: unknown): EquityOrderSpec | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.kind !== "equity_order") return null;
  const type = body.type;
  const orderClass = body.order_class;
  const tif = body.time_in_force;
  const types = new Set(["market", "limit", "stop", "stop_limit", "trailing_stop"]);
  if (typeof type !== "string" || !types.has(type)) return null;
  if (orderClass !== "simple" && orderClass !== "bracket" && orderClass !== "oto") return null;
  if (tif !== "day" && tif !== "gtc") return null;
  const num = (key: string): number | null => {
    const raw = body[key];
    if (raw == null) return null;
    return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
  };
  return {
    kind: "equity_order",
    type: type as EquityOrderSpec["type"],
    order_class: orderClass,
    time_in_force: tif,
    stop_price: num("stop_price"),
    stop_limit_price: num("stop_limit_price"),
    trail_price: num("trail_price"),
    trail_percent: num("trail_percent"),
    take_profit: num("take_profit"),
  };
}

/** Column value the existing market/limit check will accept. The spec in jsonb is the real order. */
export function columnOrderType(type: EquityOrderSpec["type"] | "market" | "limit" | null): "market" | "limit" | null {
  if (type === "limit" || type === "stop_limit") return "limit";
  if (type == null) return null;
  return "market";
}

export interface BrokerOrderView {
  id: string;
  symbol: string;
  side: string;
  type: string;
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  stop_price: number | null;
  trail_price: number | null;
  trail_percent: number | null;
  hwm: number | null;
  order_class: string | null;
  parent_order_id: string | null;
  time_in_force: string | null;
  filled_qty: number;
  filled_avg_price: number | null;
  status: string;
  submitted_at: string;
  legs: BrokerOrderView[];
}

function asNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function asOrder(value: unknown, parentId: string | null): BrokerOrderView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = row.id == null ? "" : String(row.id);
  if (!id) return null;
  const legs = Array.isArray(row.legs) ? row.legs.map((leg) => asOrder(leg, id)).filter((leg): leg is BrokerOrderView => leg != null) : [];
  return {
    id,
    symbol: row.symbol == null ? "" : String(row.symbol),
    side: row.side == null ? "" : String(row.side),
    type: String(row.type ?? row.order_type ?? ""),
    qty: asNumber(row.qty),
    notional: asNumber(row.notional),
    limit_price: asNumber(row.limit_price),
    stop_price: asNumber(row.stop_price),
    trail_price: asNumber(row.trail_price),
    trail_percent: asNumber(row.trail_percent),
    hwm: asNumber(row.hwm),
    order_class: row.order_class == null || row.order_class === "" ? null : String(row.order_class),
    parent_order_id: parentId,
    time_in_force: row.time_in_force == null ? null : String(row.time_in_force),
    filled_qty: asNumber(row.filled_qty) ?? 0,
    filled_avg_price: asNumber(row.filled_avg_price),
    status: row.status == null ? "" : String(row.status),
    submitted_at: String(row.submitted_at ?? row.created_at ?? ""),
    legs,
  };
}

/** Open orders first, then recent closed. Child legs are included once, with parent_order_id set. */
export function flattenAlpacaOrders(open: unknown, closed: unknown): BrokerOrderView[] {
  const out: BrokerOrderView[] = [];
  const seen = new Set<string>();
  const visit = (value: unknown, parentId: string | null) => {
    const order = asOrder(value, parentId);
    if (!order || seen.has(order.id)) return;
    seen.add(order.id);
    out.push(order);
    for (const leg of order.legs) visit(leg, order.id);
  };
  const walk = (payload: unknown) => {
    const rows = Array.isArray(payload) ? payload : [];
    for (const row of rows) visit(row, null);
  };
  walk(open);
  walk(closed);
  return out;
}

function isOpen(status: string): boolean {
  return OPEN.has(status);
}

function isStopType(type: string): boolean {
  return type === "stop" || type === "stop_limit" || type === "trailing_stop";
}

/**
 * Ids to cancel before a close so a child stop or its bracket sibling releases the shares.
 * A plain limit or market order with no parent and no stop leg is left alone.
 */
export function childStopIds(symbol: string, orders: BrokerOrderView[]): string[] {
  const key = symbol.trim().toUpperCase();
  const ids = new Set<string>();
  const consider = (order: BrokerOrderView) => {
    if (order.symbol.toUpperCase() !== key || !isOpen(order.status)) return;
    if (isStopType(order.type)) {
      ids.add(order.id);
      return;
    }
    const stopLegs = order.legs.filter((leg) => isOpen(leg.status) && isStopType(leg.type));
    if (stopLegs.length > 0) {
      for (const leg of stopLegs) ids.add(leg.id);
      return;
    }
    const grouped = Boolean(order.parent_order_id) || order.order_class === "bracket" || order.order_class === "oto" || order.order_class === "oco";
    if (grouped) ids.add(order.id);
  };
  for (const order of orders) {
    consider(order);
    for (const leg of order.legs) consider(leg);
  }
  return [...ids];
}
