import { parseOcc } from "./occ";
import type { OptionsStructure } from "./types";

/** Exact Alpaca paper trading host. Live and any other host are refused. */
export const PAPER_TRADING_URL = "https://paper-api.alpaca.markets";

export const AUTO_LABEL = "Robby auto (paper)";

const IDEMPOTENCY = /^[A-Za-z0-9_-]{8,48}$/;
const EQUITY = /^[A-Z]{1,5}([.][A-Z])?$/;
const CRYPTO = /^[A-Z]{2,10}\/USD$/;

export interface PaperGuardEnv {
  alpacaEnv?: string;
  tradingBaseUrl: string;
  killSwitch?: string;
  demoMode?: boolean;
}

/**
 * Why this process must not place, cancel, or close an autonomous order.
 * Live is refused first, under every other setting.
 */
export function autonomousPaperBlock(env: PaperGuardEnv): string | null {
  if (env.alpacaEnv?.trim().toLowerCase() === "live") {
    return "Autonomous orders are paper only. ALPACA_ENV is live.";
  }
  const base = env.tradingBaseUrl.trim().replace(/\/$/, "");
  if (base !== PAPER_TRADING_URL) {
    return "Autonomous orders require the Alpaca paper API (https://paper-api.alpaca.markets).";
  }
  if (env.demoMode) return "Demo mode cannot place autonomous orders.";
  const kill = (env.killSwitch ?? "on").trim().toLowerCase();
  if (kill === "off") return "Autonomous paper trading is off (ROBBY_AUTONOMOUS_PAPER=off).";
  return null;
}

export interface PaperOrderPlan {
  instrument: "equity" | "option" | "crypto";
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  contracts: number | null;
  estimated_usd: number;
  time_in_force: "day" | "gtc";
  underlying: string;
  options: OptionsStructure | null;
}

export interface DirectOrderInput {
  instrument?: "equity" | "crypto" | "option";
  symbol: string;
  side: "buy" | "sell";
  type?: "market" | "limit";
  qty?: number;
  notional?: number;
  limit_price?: number;
  contracts?: number;
}

export interface Held {
  qty: number;
  market_value: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function capBlock(estimated: number, cap: number): string | null {
  if (!Number.isFinite(estimated) || estimated <= 0) return "Couldn't price this order.";
  if (estimated > cap + 0.001) {
    return `That's about $${estimated.toFixed(0)}, over the $${cap.toFixed(0)} paper per-order limit.`;
  }
  return null;
}

/** Equity buys at a share price under $5 are refused. Sells and closes are not. */
export function pennyBlock(side: "buy" | "sell", sharePrice: number | null): string | null {
  if (side !== "buy") return null;
  if (sharePrice == null || !Number.isFinite(sharePrice)) return "Couldn't get a share price. Equity buys under $5 are refused, so a missing price is refused too.";
  if (sharePrice < 5) return "No equities under $5.";
  return null;
}

export function instrumentForSymbol(symbol: string): "equity" | "crypto" | "option" | null {
  const s = symbol.trim().toUpperCase();
  if (parseOcc(s)) return "option";
  if (CRYPTO.test(s)) return "crypto";
  if (EQUITY.test(s)) return "equity";
  return null;
}

export function validIdempotencyKey(key: string): boolean {
  return IDEMPOTENCY.test(key.trim());
}

function optionPlan(symbol: string, side: "buy" | "sell", contracts: number, limit: number, held: Held | null, cap: number): { ok: true; plan: PaperOrderPlan } | { ok: false; error: string } {
  const occ = parseOcc(symbol);
  if (!occ) return { ok: false, error: "Use an OCC symbol such as CSCO270416C00110000." };
  if (!Number.isInteger(contracts) || contracts < 1 || contracts > 100) return { ok: false, error: "Options need a whole contract count from 1 to 100." };
  if (!(limit > 0)) return { ok: false, error: "Options are limit orders at a per-share price." };
  const estimated = round2(limit * 100 * contracts);
  const over = capBlock(estimated, cap);
  if (over) return { ok: false, error: over };
  if (side === "sell") {
    if (!held || held.qty + 1e-8 < contracts) {
      return { ok: false, error: held ? `Sell of ${contracts} is larger than the long position of ${held.qty}.` : "No open long position. This sell would open a short." };
    }
  }
  const structure = occ.kind === "C" ? "long_call" : "long_put";
  const breakeven = occ.kind === "C" ? occ.strike + limit : Math.max(occ.strike - limit, 0.0001);
  return {
    ok: true,
    plan: {
      instrument: "option",
      symbol: symbol.toUpperCase(),
      side,
      type: "limit",
      qty: contracts,
      notional: null,
      limit_price: limit,
      contracts,
      estimated_usd: estimated,
      time_in_force: "day",
      underlying: occ.underlying,
      options: {
        structure,
        expiration: occ.expiration,
        strike: occ.strike,
        contracts,
        premium_usd: estimated,
        max_loss_usd: estimated,
        breakeven: Math.round(breakeven * 10000) / 10000,
      },
    },
  };
}

/** Build the paper order, or a reason it must not be sent. Does not call Alpaca. */
export function planDirectOrder(input: DirectOrderInput, ctx: { price: number | null; cap: number; held: Held | null }): { ok: true; plan: PaperOrderPlan } | { ok: false; error: string } {
  const symbol = input.symbol.trim().toUpperCase();
  const instrument = input.instrument ?? instrumentForSymbol(symbol);
  if (!instrument || instrumentForSymbol(symbol) !== instrument) {
    return { ok: false, error: "The symbol does not match that instrument. Equities are tickers, crypto is a pair like BTC/USD, and options are one OCC symbol." };
  }
  const side = input.side;
  if (instrument === "option") {
    const contracts = input.contracts ?? input.qty;
    if (contracts == null || input.limit_price == null) return { ok: false, error: "Options need contracts and a per-share limit." };
    if (input.notional != null) return { ok: false, error: "Options are priced as the per-share limit times 100 times contracts." };
    if (input.type === "market") return { ok: false, error: "Options are limit orders." };
    return optionPlan(symbol, side, contracts, input.limit_price, ctx.held, ctx.cap);
  }

  const type = input.type ?? "market";
  const hasQty = input.qty != null;
  const hasNotional = input.notional != null;
  if (hasQty === hasNotional) return { ok: false, error: "Give shares or a dollar amount, not both." };
  if (type === "limit" && (input.limit_price == null || !hasQty)) return { ok: false, error: "A limit order needs a quantity and a limit price." };
  if (type === "market" && input.limit_price != null) return { ok: false, error: "Market orders cannot include a limit price." };
  if (type === "market" && hasNotional && input.notional! < 1) return { ok: false, error: "Dollar amounts start at $1." };

  let estimated: number | null = null;
  if (hasNotional) estimated = input.notional!;
  else if (type === "limit") estimated = input.qty! * input.limit_price!;
  else if (ctx.price != null) estimated = input.qty! * ctx.price;
  if (estimated == null) return { ok: false, error: "Couldn't price this order. Use a dollar amount or a limit." };
  estimated = round2(estimated);
  const over = capBlock(estimated, ctx.cap);
  if (over) return { ok: false, error: over };

  if (instrument === "equity") {
    const share = type === "limit" ? input.limit_price! : ctx.price;
    const penny = pennyBlock(side, share);
    if (penny) return { ok: false, error: penny };
  }

  if (side === "sell") {
    if (!ctx.held || ctx.held.qty <= 0) return { ok: false, error: "No open long position. This sell would open a short." };
    if (hasQty && input.qty! > ctx.held.qty + 1e-8) return { ok: false, error: `Sell of ${input.qty} is larger than the long position of ${ctx.held.qty}.` };
    if (hasNotional && input.notional! > ctx.held.market_value + 0.01) {
      return { ok: false, error: `Sell of $${input.notional!.toFixed(2)} is larger than the position value of $${ctx.held.market_value.toFixed(2)}.` };
    }
  }

  return {
    ok: true,
    plan: {
      instrument,
      symbol,
      side,
      type,
      qty: hasQty ? input.qty! : null,
      notional: hasNotional ? round2(input.notional!) : null,
      limit_price: type === "limit" ? input.limit_price! : null,
      contracts: null,
      estimated_usd: estimated,
      time_in_force: instrument === "crypto" ? "gtc" : "day",
      underlying: symbol,
      options: null,
    },
  };
}

const ORDER_FIELDS = new Set(["idempotency_key", "idea_id", "instrument", "symbol", "side", "type", "qty", "notional", "limit_price", "contracts", "thesis"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AutonomousOrderBody {
  idempotency_key: string;
  idea_id?: string;
  instrument?: "equity" | "crypto" | "option";
  symbol?: string;
  side?: "buy" | "sell";
  type?: "market" | "limit";
  qty?: number;
  notional?: number;
  limit_price?: number;
  contracts?: number;
  thesis?: string;
}

function numField(value: unknown, name: string): number | undefined | string {
  if (value == null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) return `${name} must be a number`;
  return value;
}

export function parseOrderBody(data: unknown): { ok: true; value: AutonomousOrderBody } | { ok: false; error: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "body must be an object" };
  const body = data as Record<string, unknown>;
  const extra = Object.keys(body).filter((key) => !ORDER_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `Unknown field ${extra[0]}` };
  if (typeof body.idempotency_key !== "string" || !validIdempotencyKey(body.idempotency_key)) {
    return { ok: false, error: "idempotency_key must be 8 to 48 letters, numbers, _ or -" };
  }
  const value: AutonomousOrderBody = { idempotency_key: body.idempotency_key.trim() };
  if (body.idea_id != null) {
    if (typeof body.idea_id !== "string" || !UUID.test(body.idea_id)) return { ok: false, error: "idea_id must be a uuid" };
    value.idea_id = body.idea_id;
  }
  if (body.instrument != null) {
    if (body.instrument !== "equity" && body.instrument !== "crypto" && body.instrument !== "option") return { ok: false, error: "instrument must be equity, crypto, or option" };
    value.instrument = body.instrument;
  }
  if (body.symbol != null) {
    if (typeof body.symbol !== "string" || body.symbol.trim().length === 0) return { ok: false, error: "symbol must be a string" };
    value.symbol = body.symbol;
  }
  if (body.side != null) {
    if (body.side !== "buy" && body.side !== "sell") return { ok: false, error: "side must be buy or sell" };
    value.side = body.side;
  }
  if (body.type != null) {
    if (body.type !== "market" && body.type !== "limit") return { ok: false, error: "type must be market or limit" };
    value.type = body.type;
  }
  for (const name of ["qty", "notional", "limit_price", "contracts"] as const) {
    const parsed = numField(body[name], name);
    if (typeof parsed === "string") return { ok: false, error: parsed };
    if (parsed != null) value[name] = parsed;
  }
  if (body.thesis != null) {
    if (typeof body.thesis !== "string" || body.thesis.trim().length === 0 || body.thesis.trim().length > 2000) return { ok: false, error: "thesis must be 1 to 2000 characters" };
    value.thesis = body.thesis.trim();
  }
  if (!value.idea_id && (!value.symbol || !value.side)) return { ok: false, error: "symbol and side are required, unless idea_id is set" };
  return { ok: true, value };
}

export function parseCloseBody(data: unknown): { ok: true; value: { idempotency_key: string; symbol: string; limit_price?: number } } | { ok: false; error: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "body must be an object" };
  const body = data as Record<string, unknown>;
  const extra = Object.keys(body).filter((key) => !["idempotency_key", "symbol", "limit_price"].includes(key));
  if (extra.length > 0) return { ok: false, error: `Unknown field ${extra[0]}` };
  if (typeof body.idempotency_key !== "string" || !validIdempotencyKey(body.idempotency_key)) {
    return { ok: false, error: "idempotency_key must be 8 to 48 letters, numbers, _ or -" };
  }
  if (typeof body.symbol !== "string" || body.symbol.trim().length === 0) return { ok: false, error: "symbol is required" };
  const limit = numField(body.limit_price, "limit_price");
  if (typeof limit === "string") return { ok: false, error: limit };
  return { ok: true, value: { idempotency_key: body.idempotency_key.trim(), symbol: body.symbol, limit_price: limit } };
}

/** Close the whole long. Refuses when that would exceed the paper cap or open a short. */
export function planClose(symbol: string, ctx: { cap: number; held: Held | null; limit_price?: number; price: number | null }): { ok: true; plan: PaperOrderPlan } | { ok: false; error: string } {
  const instrument = instrumentForSymbol(symbol);
  if (!instrument) return { ok: false, error: "Use a stock ticker, a pair like BTC/USD, or one OCC symbol." };
  if (!ctx.held || ctx.held.qty <= 0) return { ok: false, error: "No open long position. A close cannot open a short." };
  if (instrument === "option") {
    if (ctx.limit_price == null) return { ok: false, error: "Closing an option needs a per-share limit." };
    return optionPlan(symbol, "sell", ctx.held.qty, ctx.limit_price, ctx.held, ctx.cap);
  }
  const estimated = round2(ctx.held.market_value > 0 ? ctx.held.market_value : (ctx.price ?? 0) * ctx.held.qty);
  const over = capBlock(estimated, ctx.cap);
  if (over) return { ok: false, error: `${over} Sell a smaller quantity with POST /api/robby/v1/alpaca/orders.` };
  return {
    ok: true,
    plan: {
      instrument,
      symbol: symbol.trim().toUpperCase(),
      side: "sell",
      type: "market",
      qty: ctx.held.qty,
      notional: null,
      limit_price: null,
      contracts: null,
      estimated_usd: estimated,
      time_in_force: instrument === "crypto" ? "gtc" : "day",
      underlying: symbol.trim().toUpperCase(),
      options: null,
    },
  };
}
