import { emptyBook, evaluateSpread, riskToOptions, type CoverBook, type SpreadLegInput } from "./defined-risk";
import { assessEquityOrder, type EquityAssessmentInput } from "./equity-stop";
import { parseOcc } from "./occ";
import type { EquityOrderSpec, OptionsStructure, PositionIntent } from "./types";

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
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  contracts: number | null;
  estimated_usd: number;
  time_in_force: "day" | "gtc";
  underlying: string;
  options: OptionsStructure | null;
  /** Set for stop, trailing stop, bracket, and OTO. Plain market and limit leave it empty. */
  equity_order?: EquityOrderSpec | null;
  /** A close cancels open child stops on this symbol before the sell. */
  cancels_stops?: boolean;
  /** Equity and crypto closes omit qty and use Alpaca's close-position endpoint. */
  liquidate?: boolean;
  /** Symbol as Alpaca reports the position, used by the close-position endpoint. */
  broker_symbol?: string;
}

export interface DirectOrderInput {
  instrument?: "equity" | "crypto" | "option";
  symbol: string;
  side: "buy" | "sell";
  type?: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  qty?: number;
  notional?: number;
  limit_price?: number;
  contracts?: number;
  time_in_force?: "day" | "gtc";
  order_class?: "simple" | "bracket" | "oto" | "mleg";
  stop_price?: number;
  stop_limit_price?: number;
  trail_price?: number;
  trail_percent?: number;
  take_profit?: number;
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

function isAdvancedEquity(input: DirectOrderInput): boolean {
  return (
    input.type === "stop" ||
    input.type === "stop_limit" ||
    input.type === "trailing_stop" ||
    input.order_class === "bracket" ||
    input.order_class === "oto" ||
    input.stop_price != null ||
    input.stop_limit_price != null ||
    input.trail_price != null ||
    input.trail_percent != null ||
    input.take_profit != null
  );
}

function equityAssessment(input: DirectOrderInput): EquityAssessmentInput {
  return {
    side: input.side,
    type: input.type ?? "market",
    order_class: input.order_class === "bracket" || input.order_class === "oto" ? input.order_class : "simple",
    qty: input.qty ?? null,
    notional: input.notional ?? null,
    limit_price: input.limit_price ?? null,
    stop_price: input.stop_price ?? null,
    stop_limit_price: input.stop_limit_price ?? null,
    trail_price: input.trail_price ?? null,
    trail_percent: input.trail_percent ?? null,
    take_profit: input.take_profit ?? null,
    time_in_force: input.time_in_force ?? null,
  };
}

/** Build the paper order, or a reason it must not be sent. Does not call Alpaca. */
export function planDirectOrder(input: DirectOrderInput, ctx: { price: number | null; cap: number; held: Held | null }): { ok: true; plan: PaperOrderPlan } | { ok: false; error: string } {
  const symbol = input.symbol.trim().toUpperCase();
  const instrument = input.instrument ?? instrumentForSymbol(symbol);
  if (!instrument || instrumentForSymbol(symbol) !== instrument) {
    return { ok: false, error: "The symbol does not match that instrument. Equities are tickers, crypto is a pair like BTC/USD, and options are one OCC symbol." };
  }
  if (isAdvancedEquity(input) && instrument !== "equity") {
    return { ok: false, error: "Stops, brackets, and trailing stops are stock orders. Options stay limit orders, and crypto stays market or limit." };
  }
  if (instrument === "crypto" && input.time_in_force === "day") {
    return { ok: false, error: "Crypto orders are good-til-canceled. Alpaca rejects a day order for these pairs." };
  }
  const side = input.side;
  if (instrument === "equity" && isAdvancedEquity(input)) {
    const assessed = assessEquityOrder(equityAssessment(input), ctx);
    if (!assessed.ok) return assessed;
    return {
      ok: true,
      plan: {
        instrument,
        symbol,
        side,
        type: assessed.spec.type,
        qty: assessed.qty,
        notional: null,
        limit_price: assessed.limit_price,
        contracts: null,
        estimated_usd: assessed.estimated,
        time_in_force: assessed.time_in_force,
        underlying: symbol,
        options: null,
        equity_order: assessed.spec,
      },
    };
  }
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
  if (instrument === "equity" && type === "market" && input.time_in_force === "gtc") {
    return { ok: false, error: "A simple market order is a day order. A bracket or OTO can be day or gtc." };
  }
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
      time_in_force: instrument === "crypto" ? "gtc" : (input.time_in_force ?? "day"),
      underlying: symbol,
      options: null,
    },
  };
}

const ORDER_FIELDS = new Set([
  "idempotency_key",
  "idea_id",
  "instrument",
  "symbol",
  "side",
  "type",
  "qty",
  "notional",
  "limit_price",
  "contracts",
  "thesis",
  "time_in_force",
  "order_class",
  "stop_price",
  "trail_price",
  "trail_percent",
  "take_profit",
  "stop_loss",
  "legs",
  "position_intent",
  "account",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AutonomousOrderBody {
  idempotency_key: string;
  idea_id?: string;
  instrument?: "equity" | "crypto" | "option";
  symbol?: string;
  side?: "buy" | "sell";
  type?: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  qty?: number;
  notional?: number;
  limit_price?: number;
  contracts?: number;
  thesis?: string;
  time_in_force?: "day" | "gtc";
  order_class?: "simple" | "bracket" | "oto" | "mleg";
  stop_price?: number;
  stop_limit_price?: number;
  trail_price?: number;
  trail_percent?: number;
  take_profit?: number;
  legs?: SpreadLegInput[];
  position_intent?: "sell_to_open";
}

function numField(value: unknown, name: string): number | undefined | string {
  if (value == null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) return `${name} must be a number`;
  return value;
}

function parsePriceObject(value: unknown, name: string, keys: string[]): Record<string, number | undefined> | string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return `${name} must be an object`;
  const body = value as Record<string, unknown>;
  const extra = Object.keys(body).filter((key) => !keys.includes(key));
  if (extra.length > 0) return `${name}.${extra[0]} is not a ${name} field`;
  const out: Record<string, number | undefined> = {};
  for (const key of keys) {
    const parsed = numField(body[key], `${name}.${key}`);
    if (typeof parsed === "string") return parsed;
    if (parsed != null) out[key] = parsed;
  }
  return out;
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
    if (body.type !== "market" && body.type !== "limit" && body.type !== "stop" && body.type !== "stop_limit" && body.type !== "trailing_stop") {
      return { ok: false, error: "type must be market, limit, stop, stop_limit, or trailing_stop" };
    }
    value.type = body.type;
  }
  if (body.time_in_force != null) {
    if (body.time_in_force !== "day" && body.time_in_force !== "gtc") return { ok: false, error: "time_in_force must be day or gtc" };
    value.time_in_force = body.time_in_force;
  }
  if (body.order_class != null) {
    if (body.order_class !== "simple" && body.order_class !== "bracket" && body.order_class !== "oto" && body.order_class !== "mleg") {
      return { ok: false, error: "order_class must be simple, bracket, oto, or mleg" };
    }
    value.order_class = body.order_class;
  }
  for (const name of ["qty", "notional", "limit_price", "contracts", "stop_price", "trail_price", "trail_percent"] as const) {
    const parsed = numField(body[name], name);
    if (typeof parsed === "string") return { ok: false, error: parsed };
    if (parsed != null) value[name] = parsed;
  }
  if (body.take_profit != null) {
    const take = parsePriceObject(body.take_profit, "take_profit", ["limit_price"]);
    if (typeof take === "string") return { ok: false, error: take };
    const limit = take.limit_price;
    if (limit == null) return { ok: false, error: "take_profit.limit_price is required" };
    value.take_profit = limit;
  }
  if (body.stop_loss != null) {
    if (body.stop_price != null) return { ok: false, error: "Send stop_price on a stop order, or stop_loss on a bracket or OTO, not both." };
    const stop = parsePriceObject(body.stop_loss, "stop_loss", ["stop_price", "limit_price"]);
    if (typeof stop === "string") return { ok: false, error: stop };
    if (stop.stop_price == null) return { ok: false, error: "stop_loss.stop_price is required" };
    value.stop_price = stop.stop_price;
    if (stop.limit_price != null) value.stop_limit_price = stop.limit_price;
  }
  if (body.position_intent != null) {
    if (body.position_intent !== "sell_to_open") return { ok: false, error: "position_intent on a single contract is sell_to_open for a covered call. Spreads put position_intent on each leg." };
    value.position_intent = "sell_to_open";
  }
  if (body.legs != null) {
    const legs = parseLegs(body.legs, false);
    if (typeof legs === "string") return { ok: false, error: legs };
    value.legs = legs;
    if (value.order_class == null) value.order_class = "mleg";
  }
  if (body.thesis != null) {
    if (typeof body.thesis !== "string" || body.thesis.trim().length === 0 || body.thesis.trim().length > 2000) return { ok: false, error: "thesis must be 1 to 2000 characters" };
    value.thesis = body.thesis.trim();
  }
  if (value.order_class === "mleg" && !value.legs) return { ok: false, error: "An mleg order needs a legs array." };
  if (!value.idea_id && !value.legs && (!value.symbol || !value.side)) return { ok: false, error: "symbol and side are required, unless idea_id is set" };
  if (value.legs && (value.symbol || value.side)) return { ok: false, error: "Put symbol and side on each leg, not on the order." };
  return { ok: true, value };
}

const INTENTS = new Set(["buy_to_open", "buy_to_close", "sell_to_open", "sell_to_close"]);

function parseLegs(value: unknown, inferClose: boolean): SpreadLegInput[] | string {
  if (!Array.isArray(value)) return "legs must be an array";
  const legs: SpreadLegInput[] = [];
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return `legs[${index}] must be an object`;
    const leg = raw as Record<string, unknown>;
    const allowed = inferClose ? ["symbol", "ratio_qty", "side", "position_intent"] : ["symbol", "ratio_qty", "side", "position_intent"];
    const extra = Object.keys(leg).filter((key) => !allowed.includes(key));
    if (extra.length > 0) return `legs[${index}].${extra[0]} is not a leg field`;
    if (typeof leg.symbol !== "string" || leg.symbol.trim().length === 0) return `legs[${index}].symbol is required`;
    if (leg.side !== "buy" && leg.side !== "sell") return `legs[${index}].side must be buy or sell`;
    if (typeof leg.ratio_qty !== "number" || !Number.isInteger(leg.ratio_qty)) return `legs[${index}].ratio_qty must be a whole number`;
    let intent = leg.position_intent;
    if (intent == null && inferClose) intent = leg.side === "buy" ? "buy_to_close" : "sell_to_close";
    if (typeof intent !== "string" || !INTENTS.has(intent)) return `legs[${index}].position_intent must be buy_to_open, buy_to_close, sell_to_open, or sell_to_close`;
    legs.push({ symbol: leg.symbol, ratio_qty: leg.ratio_qty, side: leg.side, position_intent: intent as PositionIntent });
  }
  return legs;
}

export interface CloseBody {
  idempotency_key: string;
  symbol?: string;
  limit_price?: number;
  qty?: number;
  thesis?: string;
  legs?: SpreadLegInput[];
}

export function parseCloseBody(data: unknown): { ok: true; value: CloseBody } | { ok: false; error: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "body must be an object" };
  const body = data as Record<string, unknown>;
  const extra = Object.keys(body).filter((key) => !["idempotency_key", "symbol", "limit_price", "qty", "thesis", "legs", "account"].includes(key));
  if (extra.length > 0) return { ok: false, error: `Unknown field ${extra[0]}` };
  if (typeof body.idempotency_key !== "string" || !validIdempotencyKey(body.idempotency_key)) {
    return { ok: false, error: "idempotency_key must be 8 to 48 letters, numbers, _ or -" };
  }
  const limit = numField(body.limit_price, "limit_price");
  if (typeof limit === "string") return { ok: false, error: limit };
  const qty = numField(body.qty, "qty");
  if (typeof qty === "string") return { ok: false, error: qty };
  let thesis: string | undefined;
  if (body.thesis != null) {
    if (typeof body.thesis !== "string" || body.thesis.trim().length === 0 || body.thesis.trim().length > 2000) return { ok: false, error: "thesis must be 1 to 2000 characters" };
    thesis = body.thesis.trim();
  }
  let legs: SpreadLegInput[] | undefined;
  if (body.legs != null) {
    const parsed = parseLegs(body.legs, true);
    if (typeof parsed === "string") return { ok: false, error: parsed };
    legs = parsed;
  }
  const symbol = typeof body.symbol === "string" ? body.symbol : undefined;
  if (!legs && (!symbol || symbol.trim().length === 0)) return { ok: false, error: "symbol is required" };
  if (legs && limit == null) return { ok: false, error: "Closing a spread needs a net limit_price. Positive is a debit. Negative is a credit." };
  return { ok: true, value: { idempotency_key: body.idempotency_key.trim(), symbol, limit_price: limit, qty, thesis, legs } };
}

/** Turn a validated spread or covered call into the paper plan. Does not call Alpaca. */
export function planSpreadOrder(order: { order_class: "simple" | "mleg"; qty: number; limit_price: number; legs: SpreadLegInput[] }, book: CoverBook, cap: number): { ok: true; plan: PaperOrderPlan } | { ok: false; error: string } {
  const evaluated = evaluateSpread(order, book, cap);
  if (!evaluated.ok) return evaluated;
  const risk = evaluated.risk;
  const amount = risk.max_loss_usd > 0 ? risk.max_loss_usd : Math.abs(risk.net_debit_usd) > 0 ? Math.abs(risk.net_debit_usd) : 0.01;
  return {
    ok: true,
    plan: {
      instrument: "option",
      symbol: risk.order_class === "mleg" ? risk.underlying : (risk.legs[0]?.symbol ?? risk.underlying),
      side: risk.net_debit_usd >= 0 ? "buy" : "sell",
      type: "limit",
      qty: order.qty,
      notional: null,
      limit_price: order.limit_price,
      contracts: order.qty,
      estimated_usd: round2(amount),
      time_in_force: "day",
      underlying: risk.underlying,
      options: riskToOptions(risk, order.qty),
    },
  };
}

export { emptyBook };

/** Close the whole long. Refuses when that would exceed the paper cap or open a short. */
export function planClose(symbol: string, ctx: { cap: number; held: Held | null; limit_price?: number; price: number | null; broker_symbol?: string }): { ok: true; plan: PaperOrderPlan } | { ok: false; error: string } {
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
      cancels_stops: true,
      liquidate: true,
      broker_symbol: ctx.broker_symbol ?? symbol.trim().toUpperCase(),
    },
  };
}
