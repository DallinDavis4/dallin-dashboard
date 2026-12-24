import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import {
  alpacaEnvNames,
  alpacaTradingHost,
  paperCapForSlot,
  slotMode,
  type AlpacaSlot,
} from "@/lib/alpaca-accounts";
import { isDemoMode } from "@/lib/env";
import { paperOrderCapUsd, liveOrderCapUsd, orderCapUsd } from "@/lib/order-cap";
import { BARS_QUERY, HISTORY_QUERY, historyPoints, type Point, type Range } from "@/lib/portfolio";
import { paperMlegBlock } from "@/lib/robby/defined-risk";
import { flattenAlpacaOrders, paperEquityBlock, type BrokerOrderView } from "@/lib/robby/equity-stop";
import type { EquityOrderSpec } from "@/lib/robby/types";

export type { AlpacaSlot } from "@/lib/alpaca-accounts";

const slotStore = new AsyncLocalStorage<AlpacaSlot>();

/** The book for this request. Callers that never set one stay on the original $100k account. */
export function currentAlpacaSlot(): AlpacaSlot {
  return slotStore.getStore() ?? "100k";
}

export function withAlpacaSlot<T>(slot: AlpacaSlot, run: () => Promise<T>): Promise<T> {
  return slotStore.run(slot, run);
}

/**
 * Alpaca brokerage, server side only. Keys live in Vercel env vars and never reach the browser.
 * Paper trading unless ALPACA_ENV is exactly "live".
 */
export type TradingMode = "paper" | "live";

export function tradingMode(slot: AlpacaSlot = currentAlpacaSlot()): TradingMode {
  return slotMode(slot, process.env.ALPACA_ENV);
}

export function hasAlpaca(slot: AlpacaSlot = currentAlpacaSlot()): boolean {
  const names = alpacaEnvNames(slot);
  return Boolean(process.env[names.keyId] && process.env[names.secret]);
}

function slotPaperCap(slot: AlpacaSlot = currentAlpacaSlot()): number {
  const names = alpacaEnvNames(slot);
  return paperCapForSlot(slot, process.env[names.paperCap], paperOrderCapUsd);
}

/** Largest single live order, in dollars. Paper orders use effectiveOrderCapUsd. */
export function maxOrderUsd(): number {
  return liveOrderCapUsd(process.env.ALPACA_MAX_ORDER_USD);
}

/** Paper cap when ALPACA_ENV is not exactly live. Live keeps maxOrderUsd. */
export function effectiveOrderCapUsd(slot: AlpacaSlot = currentAlpacaSlot()): number {
  if (slot !== "100k") return slotPaperCap(slot);
  return orderCapUsd(tradingMode("100k"), {
    live: process.env.ALPACA_MAX_ORDER_USD,
    paper: process.env.ALPACA_PAPER_MAX_ORDER_USD,
  });
}

/** Local demo mode only: point at a fake Alpaca for tests. Ignored in production. */
const testUrl = () => (isDemoMode ? process.env.ALPACA_TEST_URL : undefined);

function tradingBase(slot: AlpacaSlot = currentAlpacaSlot()): string {
  return alpacaTradingHost(slot, { alpacaEnv: process.env.ALPACA_ENV, testUrl: testUrl() });
}

/** The brokerage host this process will call. Autonomous paper orders require the paper host. */
export function tradingBaseUrl(): string {
  return tradingBase();
}
const dataBase = () => testUrl() ?? "https://data.alpaca.markets";

export class AlpacaError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(base: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const slot = currentAlpacaSlot();
  const names = alpacaEnvNames(slot);
  if (!hasAlpaca(slot)) throw new AlpacaError("Alpaca is not connected", 503);
  const res = await fetch(base + path, {
    method: init.method ?? "GET",
    headers: {
      "APCA-API-KEY-ID": process.env[names.keyId]!,
      "APCA-API-SECRET-KEY": process.env[names.secret]!,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new AlpacaError(json.message ?? `Alpaca error ${res.status}`, res.status);
  return json as T;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export type Account = {
  equity: number;
  last_equity: number;
  day_pl: number;
  day_pl_pct: number;
  cash: number;
  buying_power: number;
  status: string;
  trading_blocked: boolean;
};
export type Position = {
  symbol: string;
  qty: number;
  side: string;
  avg_entry_price: number;
  current_price: number;
  market_value: number;
  unrealized_pl: number;
  unrealized_plpc: number;
  day_pl: number;
  asset_class: string | null;
  name: string | null;
};
export type Order = {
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
  legs: Order[];
};
export type Clock = { is_open: boolean; next_open: string; next_close: string };

export async function getAccount(): Promise<Account> {
  const a = await call<Record<string, string | boolean>>(tradingBase(), "/v2/account");
  const equity = num(a.equity) ?? 0;
  const last = num(a.last_equity) ?? equity;
  return {
    equity,
    last_equity: last,
    day_pl: equity - last,
    day_pl_pct: last ? (equity - last) / last : 0,
    cash: num(a.cash) ?? 0,
    buying_power: num(a.buying_power) ?? 0,
    status: String(a.status ?? ""),
    trading_blocked: Boolean(a.trading_blocked || a.account_blocked),
  };
}

export async function getPositions(): Promise<Position[]> {
  const ps = await call<Record<string, string>[]>(tradingBase(), "/v2/positions");
  return ps.map((p) => ({
    symbol: p.symbol,
    qty: num(p.qty) ?? 0,
    side: p.side,
    avg_entry_price: num(p.avg_entry_price) ?? 0,
    current_price: num(p.current_price) ?? 0,
    market_value: num(p.market_value) ?? 0,
    unrealized_pl: num(p.unrealized_pl) ?? 0,
    unrealized_plpc: num(p.unrealized_plpc) ?? 0,
    day_pl: num(p.unrealized_intraday_pl) ?? 0,
    asset_class: p.asset_class ?? null,
    name: p.name ?? null,
  }));
}

export async function getOrders(): Promise<Order[]> {
  const [open, closed] = await Promise.all([
    call<unknown>(tradingBase(), "/v2/orders?status=open&limit=100&nested=true&direction=desc"),
    call<unknown>(tradingBase(), "/v2/orders?status=closed&limit=20&nested=true&direction=desc"),
  ]);
  return flattenAlpacaOrders(open, closed).map(presentOrder);
}

export async function getOrder(id: string): Promise<Order> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AlpacaError("Unknown order", 400);
  return toOrder(await call<unknown>(tradingBase(), `/v2/orders/${id}?nested=true`));
}

function presentOrder(view: BrokerOrderView): Order {
  return {
    id: view.id,
    symbol: view.symbol,
    side: view.side,
    type: view.type,
    qty: view.qty,
    notional: view.notional,
    limit_price: view.limit_price,
    stop_price: view.stop_price,
    trail_price: view.trail_price,
    trail_percent: view.trail_percent,
    hwm: view.hwm,
    order_class: view.order_class,
    parent_order_id: view.parent_order_id,
    time_in_force: view.time_in_force,
    filled_qty: view.filled_qty,
    filled_avg_price: view.filled_avg_price,
    status: view.status,
    submitted_at: view.submitted_at,
    legs: view.legs.map(presentOrder),
  };
}

function toOrder(raw: unknown): Order {
  const [order] = flattenAlpacaOrders([raw], []);
  if (!order) throw new AlpacaError("Alpaca returned an unreadable order.", 502);
  return presentOrder(order);
}

export async function getClock(): Promise<Clock> {
  return call<Clock>(tradingBase(), "/v2/clock");
}

/** Latest trade price (free IEX feed). */
export async function latestPrice(symbol: string): Promise<number | null> {
  try {
    const r = await call<{ trade?: { p?: number } }>(dataBase(), `/v2/stocks/${encodeURIComponent(symbol)}/trades/latest?feed=iex`);
    return typeof r.trade?.p === "number" ? r.trade.p : null;
  } catch {
    return null;
  }
}

export type Bar = { t: string; c: number };

/** Recent five-minute bars (free IEX feed), newest last. */
export async function getBars(symbol: string, range: Range = "1D"): Promise<Bar[]> {
  const { timeframe, days } = BARS_QUERY[range];
  const start = new Date(Date.now() - days * 24 * 3600_000).toISOString();
  const r = await call<{ bars?: { t: string; c: number }[] | null }>(
    dataBase(),
    `/v2/stocks/${encodeURIComponent(symbol)}/bars?timeframe=${timeframe}&feed=iex&limit=1000&sort=desc&start=${encodeURIComponent(start)}`,
  );
  // For one day, the newest 78 five minute bars is about one trading day.
  const bars = range === "1D" ? (r.bars ?? []).slice(0, 78) : (r.bars ?? []);
  return bars.reverse().map((b) => ({ t: b.t, c: b.c }));
}

/** Account value over time, for the Trading page chart. Read only. */
export async function getPortfolioHistory(range: Range): Promise<{ points: Point[]; base: number | null }> {
  const { period, timeframe } = HISTORY_QUERY[range];
  const r = await call<{ timestamp?: number[] | null; equity?: (number | string | null)[] | null; base_value?: number | string | null }>(
    tradingBase(),
    `/v2/account/portfolio/history?period=${period}&timeframe=${timeframe}${range === "1D" ? "&intraday_reporting=market_hours&pnl_reset=per_day" : ""}`,
  );
  const points = historyPoints(r);
  // For one day the base is yesterday's close; longer ranges measure from their first point.
  const base = range === "1D" ? (num(r.base_value) ?? points[0]?.v ?? null) : (points[0]?.v ?? null);
  return { points, base };
}

/** US stocks and ETFs. Amount is shares (qty) or dollars (notional, market orders only). */
export const orderInput = z
  .object({
    symbol: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{1,5}([.][A-Z])?$/, "Use a stock ticker like AAPL"),
    side: z.enum(["buy", "sell"]),
    qty: z.coerce.number().positive().max(100_000).optional(),
    notional: z.coerce.number().min(1).optional(),
    type: z.enum(["market", "limit"]).default("market"),
    limit_price: z.coerce.number().positive().optional(),
  })
  .refine((o) => (o.qty === undefined) !== (o.notional === undefined), { message: "Give shares or dollars, not both" })
  .refine((o) => o.type !== "limit" || o.limit_price !== undefined, { message: "A limit order needs a limit price" })
  .refine((o) => o.notional === undefined || o.type === "market", { message: "Dollar amounts work with market orders only" });
export type OrderInput = z.infer<typeof orderInput>;

export type OrderPreview = OrderInput & { mode: TradingMode; price: number | null; estimated_usd: number; market_open: boolean };

/** Checks an order against the limits and prices it, without sending it. */
export async function previewOrder(o: OrderInput): Promise<OrderPreview> {
  const [price, clock] = await Promise.all([o.type === "limit" ? Promise.resolve(o.limit_price!) : latestPrice(o.symbol), getClock()]);
  const estimated = o.notional ?? (price !== null && o.qty !== undefined ? price * o.qty : null);
  if (estimated === null) throw new AlpacaError(`Couldn't get a price for ${o.symbol}. Check the ticker, or use a limit price.`, 400);
  const max = effectiveOrderCapUsd();
  if (estimated > max) {
    throw new AlpacaError(`That's about $${estimated.toFixed(0)}, over the $${max.toFixed(0)} per-order limit.`, 400);
  }
  return { ...o, mode: tradingMode(), price, estimated_usd: estimated, market_open: clock.is_open };
}

export async function placeOrder(o: OrderInput, clientOrderId?: string, timeInForce: "day" | "gtc" = "day"): Promise<Order> {
  await previewOrder(o); // limits are checked again at send time, never trusted from the browser
  const body: Record<string, string> = {
    symbol: o.symbol,
    side: o.side,
    type: o.type,
    time_in_force: timeInForce,
  };
  if (o.qty !== undefined) body.qty = String(o.qty);
  if (o.notional !== undefined) body.notional = o.notional.toFixed(2);
  if (o.limit_price !== undefined) body.limit_price = String(o.limit_price);
  if (clientOrderId) body.client_order_id = clientOrderId;
  return toOrder(await call<unknown>(tradingBase(), "/v2/orders", { method: "POST", body }));
}

function alpacaPrice(n: number): string {
  return n.toFixed(2);
}

/** Stop, trailing stop, bracket, and OTO. Refuses the live API even if a caller forgets the paper guard. */
export async function placePaperEquityOrder(
  o: { symbol: string; side: "buy" | "sell"; spec: EquityOrderSpec; qty: number; limit_price: number | null; estimated_usd: number },
  clientOrderId?: string,
): Promise<Order> {
  const blocked = paperEquityBlock(tradingMode(), tradingBase());
  if (blocked) throw new AlpacaError(blocked, 403);
  const max = slotPaperCap();
  if (o.estimated_usd > max + 0.001) {
    throw new AlpacaError(`That's about $${o.estimated_usd.toFixed(0)}, over the $${max.toFixed(0)} paper per-order limit.`, 400);
  }
  const spec = o.spec;
  const body: Record<string, unknown> = {
    symbol: o.symbol,
    side: o.side,
    type: spec.type === "stop_limit" ? "stop_limit" : spec.order_class === "simple" ? spec.type : spec.type,
    time_in_force: spec.time_in_force,
    qty: String(o.qty),
  };
  if (spec.order_class === "bracket" || spec.order_class === "oto") {
    body.order_class = spec.order_class;
    if (spec.type === "limit" && o.limit_price != null) body.limit_price = alpacaPrice(o.limit_price);
    if (spec.order_class === "bracket" && spec.take_profit != null) body.take_profit = { limit_price: alpacaPrice(spec.take_profit) };
    if (spec.stop_price != null) {
      const stop: Record<string, string> = { stop_price: alpacaPrice(spec.stop_price) };
      if (spec.stop_limit_price != null) stop.limit_price = alpacaPrice(spec.stop_limit_price);
      body.stop_loss = stop;
    }
  } else if (spec.type === "stop" && spec.stop_price != null) {
    body.stop_price = alpacaPrice(spec.stop_price);
  } else if (spec.type === "stop_limit" && spec.stop_price != null && o.limit_price != null) {
    body.stop_price = alpacaPrice(spec.stop_price);
    body.limit_price = alpacaPrice(o.limit_price);
  } else if (spec.type === "trailing_stop") {
    if (spec.trail_price != null) body.trail_price = alpacaPrice(spec.trail_price);
    if (spec.trail_percent != null) body.trail_percent = String(spec.trail_percent);
  }
  if (clientOrderId) body.client_order_id = clientOrderId;
  return toOrder(await call<unknown>(tradingBase(), "/v2/orders", { method: "POST", body }));
}

const cryptoPair = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2,10}\/USD$/, "Use a pair like BTC/USD");

export const cryptoOrderInput = z
  .object({
    symbol: cryptoPair,
    side: z.enum(["buy", "sell"]),
    type: z.enum(["market", "limit"]).default("market"),
    qty: z.number().positive().max(1_000_000).optional(),
    notional: z.number().positive().max(10_000_000).optional(),
    limit_price: z.number().positive().max(10_000_000).optional(),
  })
  .refine((o) => (o.qty === undefined) !== (o.notional === undefined), { message: "Give coins or dollars, not both" })
  .refine((o) => o.type !== "limit" || (o.limit_price !== undefined && o.qty !== undefined), {
    message: "A crypto limit order needs a coin quantity and a limit price",
  })
  .refine((o) => o.notional === undefined || o.type === "market", { message: "Dollar amounts work with market orders only" });
export type CryptoOrderInput = z.infer<typeof cryptoOrderInput>;

async function latestCryptoPrice(symbol: string): Promise<number | null> {
  try {
    const r = await call<{ trades?: Record<string, { p?: number }> }>(
      dataBase(),
      `/v1beta3/crypto/us/latest/trades?symbols=${encodeURIComponent(symbol)}`,
    );
    const price = r.trades?.[symbol]?.p;
    return typeof price === "number" ? price : null;
  } catch {
    return null;
  }
}

/** Crypto orders use gtc. Alpaca rejects time_in_force day for these pairs. */
export async function placeCryptoOrder(o: CryptoOrderInput, clientOrderId?: string): Promise<Order> {
  const price = o.limit_price ?? (o.notional === undefined ? await latestCryptoPrice(o.symbol) : null);
  const estimated = o.notional ?? (price !== null && o.qty !== undefined ? price * o.qty : null);
  if (estimated === null) throw new AlpacaError(`Couldn't price ${o.symbol}. Use a dollar amount or a limit.`, 400);
  const max = effectiveOrderCapUsd();
  if (estimated > max) throw new AlpacaError(`That's about $${estimated.toFixed(0)}, over the $${max.toFixed(0)} per-order limit.`, 400);
  const body: Record<string, string> = {
    symbol: o.symbol,
    side: o.side,
    type: o.type,
    time_in_force: "gtc",
  };
  if (o.qty !== undefined) body.qty = String(o.qty);
  if (o.notional !== undefined) body.notional = o.notional.toFixed(2);
  if (o.limit_price !== undefined) body.limit_price = String(o.limit_price);
  if (clientOrderId) body.client_order_id = clientOrderId;
  return toOrder(await call<Record<string, string | null>>(tradingBase(), "/v2/orders", { method: "POST", body }));
}

/** A long option bought to open, always a limit order. Contract is an OCC symbol like AAPL261218C00200000. */
export const optionOrderInput = z.object({
  asset: z.literal("option"),
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,6}\d{6}[CP]\d{8}$/, "Use an option contract symbol"),
  side: z.literal("buy"),
  qty: z.coerce.number().int().min(1).max(100),
  limit_price: z.coerce.number().positive().max(100_000),
});
export type OptionOrderInput = z.infer<typeof optionOrderInput>;
export type OptionPreview = OptionOrderInput & { mode: TradingMode; price: number | null; estimated_usd: number; market_open: boolean };

export async function previewOptionOrder(o: OptionOrderInput): Promise<OptionPreview> {
  const clock = await getClock();
  const estimated = o.limit_price * 100 * o.qty;
  const max = effectiveOrderCapUsd();
  if (estimated > max) {
    throw new AlpacaError(`That's about $${estimated.toFixed(0)}, over the $${max.toFixed(0)} per-order limit.`, 400);
  }
  return { ...o, mode: tradingMode(), price: o.limit_price, estimated_usd: estimated, market_open: clock.is_open };
}

export async function placeOptionOrder(o: OptionOrderInput): Promise<Order> {
  await previewOptionOrder(o); // limits are checked again at send time
  const body: Record<string, string> = {
    symbol: o.symbol,
    side: "buy",
    type: "limit",
    time_in_force: "day",
    qty: String(o.qty),
    limit_price: String(o.limit_price),
    position_intent: "buy_to_open",
  };
  return toOrder(await call<Record<string, string | null>>(tradingBase(), "/v2/orders", { method: "POST", body }));
}

/** Buy to open or sell to close. sell_to_open is a paper covered call after the risk check. */
export async function placeDefinedRiskOption(
  o: { symbol: string; side: "buy" | "sell"; qty: number; limit_price: number; position_intent?: "buy_to_open" | "sell_to_close" | "sell_to_open"; risk_usd?: number },
  clientOrderId?: string,
): Promise<Order> {
  const intent = o.position_intent ?? (o.side === "buy" ? "buy_to_open" : "sell_to_close");
  if (intent === "sell_to_open") {
    const blocked = paperMlegBlock(tradingMode(), tradingBase());
    if (blocked) throw new AlpacaError(blocked, 403);
  }
  const max = intent === "sell_to_open" ? slotPaperCap() : effectiveOrderCapUsd();
  const risk = Math.max(o.limit_price * 100 * o.qty, o.risk_usd ?? 0);
  if (risk > max + 0.001) throw new AlpacaError(`That's about $${risk.toFixed(0)}, over the $${max.toFixed(0)} per-order limit.`, 400);
  const body: Record<string, string> = {
    symbol: o.symbol,
    side: o.side,
    type: "limit",
    time_in_force: "day",
    qty: String(o.qty),
    limit_price: String(o.limit_price),
    position_intent: intent,
  };
  if (clientOrderId) body.client_order_id = clientOrderId;
  return toOrder(await call<unknown>(tradingBase(), "/v2/orders", { method: "POST", body }));
}

/** One multi-leg option order. Positive limit is a debit, negative is a credit. Paper only. */
export async function placePaperMleg(
  o: { qty: number; limit_price: number; max_loss_usd: number; legs: { symbol: string; ratio_qty: number; side: "buy" | "sell"; position_intent: string }[] },
  clientOrderId?: string,
): Promise<Order> {
  const blocked = paperMlegBlock(tradingMode(), tradingBase());
  if (blocked) throw new AlpacaError(blocked, 403);
  const max = slotPaperCap();
  if (o.max_loss_usd > max + 0.001) throw new AlpacaError(`Max loss is about $${o.max_loss_usd.toFixed(0)}, over the $${max.toFixed(0)} paper per-order limit.`, 400);
  const body: Record<string, unknown> = {
    order_class: "mleg",
    qty: String(o.qty),
    type: "limit",
    limit_price: o.limit_price.toFixed(2),
    time_in_force: "day",
    legs: o.legs.map((leg) => ({
      symbol: leg.symbol,
      ratio_qty: String(leg.ratio_qty),
      side: leg.side,
      position_intent: leg.position_intent,
    })),
  };
  if (clientOrderId) body.client_order_id = clientOrderId;
  return toOrder(await call<unknown>(tradingBase(), "/v2/orders", { method: "POST", body }));
}

export async function markPrice(symbol: string, instrument: "equity" | "crypto"): Promise<number | null> {
  return instrument === "crypto" ? latestCryptoPrice(symbol) : latestPrice(symbol);
}

export async function getOrderByClientOrderId(id: string): Promise<Order> {
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(id)) throw new AlpacaError("Unknown order", 400);
  return toOrder(
    await call<Record<string, string | null>>(tradingBase(), `/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(id)}`),
  );
}

export function positionKey(symbol: string): string {
  return symbol.toUpperCase().replaceAll("/", "");
}

/** Long size available to sell. A short counts as no long, so a sell cannot add to it. */
export async function longPosition(symbol: string): Promise<{ qty: number; market_value: number; symbol: string } | null> {
  const positions = await getPositions();
  const key = positionKey(symbol);
  const hit = positions.find((p) => positionKey(p.symbol) === key);
  if (!hit || hit.side !== "long" || hit.qty <= 0) return null;
  return { qty: hit.qty, market_value: Math.abs(hit.market_value), symbol: hit.symbol };
}

/** Close the whole position. Alpaca uses the exact available qty, so a fractional share is not rounded up. */
export async function closePosition(symbol: string): Promise<Order> {
  return toOrder(await call<unknown>(tradingBase(), `/v2/positions/${encodeURIComponent(symbol)}`, { method: "DELETE" }));
}

export interface AlpacaBook {
  mode: TradingMode;
  equity: number;
  cash: number;
  buying_power: number;
  options_approved_level: number | null;
  options_trading_level: number | null;
  trading_blocked: boolean;
  positions: Position[];
  orders: Order[];
}

/** Read-only view of the connected account. The payload has no API keys. */
export async function getAlpacaBook(): Promise<AlpacaBook> {
  const [raw, positions, orders] = await Promise.all([
    call<Record<string, string | number | boolean | null>>(tradingBase(), "/v2/account"),
    getPositions(),
    getOrders(),
  ]);
  return {
    mode: tradingMode(),
    equity: num(raw.equity) ?? 0,
    cash: num(raw.cash) ?? 0,
    buying_power: num(raw.buying_power) ?? 0,
    options_approved_level: num(raw.options_approved_level),
    options_trading_level: num(raw.options_trading_level),
    trading_blocked: Boolean(raw.trading_blocked || raw.account_blocked),
    positions,
    orders,
  };
}

export async function cancelOrder(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AlpacaError("Unknown order", 400);
  await call(tradingBase(), `/v2/orders/${id}`, { method: "DELETE" });
}

export type NewsItem = {
  id: string;
  headline: string;
  summary: string;
  source: string;
  url: string | null;
  symbols: string[];
  created_at: string;
  holding: boolean;
  watchlist: boolean;
};

const stripHtml = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

function shorten(s: string, max = 240): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return stop > 100 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" ")).trimEnd()}…`;
}

type RawNews = {
  id: number | string;
  headline?: string;
  summary?: string;
  content?: string;
  source?: string;
  url?: string;
  symbols?: string[];
  created_at?: string;
};

/** Today's stock news (Alpaca news feed, same keys): holdings and the watchlist first-class, plus the broader market. */
export async function getNews(holdings: string[], watchlist: string[] = []): Promise<NewsItem[]> {
  const held = new Set(holdings.map((s) => s.toUpperCase()));
  const watched = new Set(watchlist.map((s) => s.toUpperCase()).filter((s) => !held.has(s)));
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const q = (extra: string) => `/v1beta1/news?sort=desc&include_content=true&start=${encodeURIComponent(since)}&${extra}`;
  const forSymbols = (set: Set<string>) =>
    set.size
      ? call<{ news?: RawNews[] }>(dataBase(), q(`limit=30&symbols=${encodeURIComponent([...set].slice(0, 50).join(","))}`))
      : Promise.resolve({ news: [] as RawNews[] });
  const [mine, watching, market] = await Promise.all([
    forSymbols(held),
    forSymbols(watched),
    call<{ news?: RawNews[] }>(dataBase(), q("limit=40")),
  ]);
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  for (const n of [...(mine.news ?? []), ...(watching.news ?? []), ...(market.news ?? [])]) {
    const id = String(n.id);
    if (seen.has(id) || !n.headline) continue;
    seen.add(id);
    const body = stripHtml(n.summary || n.content || "");
    const symbols = (n.symbols ?? []).slice(0, 6);
    let url: string | null = null;
    try {
      const u = new URL(n.url ?? "");
      if (u.protocol === "https:" || u.protocol === "http:") url = u.href;
    } catch {
      // no usable link
    }
    items.push({
      id,
      headline: stripHtml(n.headline),
      summary: shorten(body),
      source: n.source ?? "",
      url,
      symbols,
      created_at: n.created_at ?? "",
      holding: symbols.some((s) => held.has(s.toUpperCase())),
      watchlist: symbols.some((s) => watched.has(s.toUpperCase())),
    });
  }
  return items.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 70);
}
