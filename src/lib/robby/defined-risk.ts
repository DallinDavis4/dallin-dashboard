import { parseOcc } from "./occ";
import type { OptionRight, OptionStructureName, OptionsStructure, PositionIntent, SpreadLeg } from "./types";

/** Alpaca paper host. Multi-leg and covered-call orders never go to the live API. */
export const PAPER_MLEG_URL = "https://paper-api.alpaca.markets";

const MULTIPLIER = 100;

export function paperMlegBlock(mode: "paper" | "live", tradingBaseUrl: string): string | null {
  if (mode === "live") return "Multi-leg and covered-call orders are paper only.";
  const base = tradingBaseUrl.trim().replace(/\/$/, "");
  if (base !== PAPER_MLEG_URL) return "Multi-leg and covered-call orders require the Alpaca paper API (https://paper-api.alpaca.markets).";
  return null;
}

export interface SpreadLegInput {
  symbol: string;
  ratio_qty: number;
  side: "buy" | "sell";
  position_intent: PositionIntent;
}

export interface SpreadOrder {
  order_class: "simple" | "mleg";
  qty: number;
  limit_price: number;
  legs: SpreadLegInput[];
}

export interface CoverBook {
  positions: { symbol: string; qty: number }[];
  shares: number;
  share_price: number | null;
}

export interface RiskReport {
  strategy: OptionStructureName;
  underlying: string;
  expiration: string;
  strike: number;
  max_loss_usd: number;
  max_profit_usd: number | null;
  breakevens: number[];
  net_debit_usd: number;
  order_class: "simple" | "mleg";
  legs: SpreadLeg[];
}

export type RiskOutcome = { ok: true; risk: RiskReport } | { ok: false; error: string };

interface RiskLeg {
  symbol: string;
  right: OptionRight;
  strike: number;
  expiration: string;
  qty: number;
}

interface Expanded extends RiskLeg {
  side: "buy" | "sell";
  intent: PositionIntent;
  ratio_qty: number;
  contracts: number;
}

const LABELS: Record<string, string> = {
  long_call: "Long call",
  long_put: "Long put",
  bull_call_spread: "Bull call spread",
  bear_call_spread: "Bear call spread",
  bull_put_spread: "Bull put spread",
  bear_put_spread: "Bear put spread",
  long_straddle: "Long straddle",
  long_strangle: "Long strangle",
  call_calendar: "Call calendar",
  put_calendar: "Put calendar",
  call_diagonal: "Call diagonal",
  put_diagonal: "Put diagonal",
  call_butterfly: "Call butterfly",
  put_butterfly: "Put butterfly",
  iron_condor: "Iron condor",
  iron_butterfly: "Iron butterfly",
  covered_call: "Covered call",
  custom_spread: "Defined-risk spread",
};

export function strategyLabel(structure: string, legs?: SpreadLeg[]): string {
  const name = LABELS[structure] ?? structure.replaceAll("_", " ");
  if (!legs?.length) return name;
  const opens = legs.some((leg) => leg.position_intent.endsWith("to_open"));
  const closes = legs.some((leg) => leg.position_intent.endsWith("to_close"));
  if (opens && closes) return `Roll ${name}`;
  if (closes && !opens) return `Close ${name}`;
  return name;
}

export function emptyBook(): CoverBook {
  return { positions: [], shares: 0, share_price: null };
}

function money(n: number): number {
  return Math.round(n * 100) / 100;
}
function price4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
function isCents(n: number): boolean {
  return Number.isFinite(n) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
}
function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}
function rightOf(kind: "C" | "P"): OptionRight {
  return kind === "C" ? "call" : "put";
}
function unitize(legs: RiskLeg[]): RiskLeg[] {
  const g = legs.reduce((n, leg) => gcd(n, Math.round(Math.abs(leg.qty))), 0) || 1;
  return legs.map((leg) => ({ ...leg, qty: leg.qty / g }));
}
function sameExpiry(legs: RiskLeg[]): boolean {
  return legs.every((leg) => leg.expiration === legs[0]?.expiration);
}
function near(n: number, target: number): boolean {
  return Math.abs(n - target) < 1e-6;
}

export function nameStrategy(legs: RiskLeg[]): OptionStructureName {
  const live = legs.filter((leg) => Math.abs(leg.qty) > 1e-9);
  if (live.length === 0) return "custom_spread";
  const units = unitize(live);
  if (units.length === 1) {
    const leg = units[0];
    if (leg && near(leg.qty, 1)) return leg.right === "call" ? "long_call" : "long_put";
    return "custom_spread";
  }
  if (units.length === 2) {
    const [a, b] = [...units].sort((x, y) => x.strike - y.strike || x.expiration.localeCompare(y.expiration));
    if (!a || !b) return "custom_spread";
    if (a.right !== b.right && a.expiration === b.expiration && near(a.qty, 1) && near(b.qty, 1)) {
      return a.strike === b.strike ? "long_straddle" : "long_strangle";
    }
    if (a.right === b.right && near(Math.abs(a.qty), 1) && near(Math.abs(b.qty), 1) && a.qty * b.qty < 0) {
      const short = a.qty < 0 ? a : b;
      const long = a.qty > 0 ? a : b;
      if (short.expiration < long.expiration) {
        return short.strike === long.strike ? (short.right === "call" ? "call_calendar" : "put_calendar") : short.right === "call" ? "call_diagonal" : "put_diagonal";
      }
      if (short.expiration === long.expiration) {
        if (short.right === "call") return long.strike < short.strike ? "bull_call_spread" : "bear_call_spread";
        return long.strike > short.strike ? "bear_put_spread" : "bull_put_spread";
      }
    }
  }
  if (units.length === 3 && sameExpiry(units)) {
    const [low, mid, high] = [...units].sort((x, y) => x.strike - y.strike);
    if (low && mid && high && low.right === mid.right && mid.right === high.right && near(low.qty, 1) && near(mid.qty, -2) && near(high.qty, 1)) {
      return low.right === "call" ? "call_butterfly" : "put_butterfly";
    }
  }
  if (units.length === 4 && sameExpiry(units) && units.every((leg) => near(Math.abs(leg.qty), 1))) {
    const puts = units.filter((leg) => leg.right === "put");
    const calls = units.filter((leg) => leg.right === "call");
    const longPut = puts.find((leg) => leg.qty > 0);
    const shortPut = puts.find((leg) => leg.qty < 0);
    const longCall = calls.find((leg) => leg.qty > 0);
    const shortCall = calls.find((leg) => leg.qty < 0);
    if (longPut && shortPut && longCall && shortCall && longPut.strike < shortPut.strike && longCall.strike > shortCall.strike && shortPut.strike <= shortCall.strike) {
      return shortPut.strike === shortCall.strike ? "iron_butterfly" : "iron_condor";
    }
  }
  return "custom_spread";
}

function intrinsic(leg: RiskLeg, spot: number): number {
  const per = leg.right === "call" ? Math.max(spot - leg.strike, 0) : Math.max(leg.strike - spot, 0);
  return leg.qty * MULTIPLIER * per;
}

export interface PackageMath {
  unbounded: boolean;
  max_loss_usd: number;
  max_profit_usd: number | null;
  breakevens: number[];
}

export function packageMath(legs: RiskLeg[], debitCash: number): PackageMath {
  const live = legs.filter((leg) => Math.abs(leg.qty) > 1e-9);
  const pnl = (spot: number) => live.reduce((n, leg) => n + intrinsic(leg, spot), 0) - debitCash;
  const slope = live.filter((leg) => leg.right === "call").reduce((n, leg) => n + leg.qty, 0) * MULTIPLIER;
  if (slope < -1e-6) return { unbounded: true, max_loss_usd: Number.POSITIVE_INFINITY, max_profit_usd: null, breakevens: [] };
  const strikes = [...new Set(live.map((leg) => leg.strike))].sort((a, b) => a - b);
  const points = [0, ...strikes];
  let minP = Number.POSITIVE_INFINITY;
  let maxP = Number.NEGATIVE_INFINITY;
  for (const spot of points) {
    const value = pnl(spot);
    minP = Math.min(minP, value);
    maxP = Math.max(maxP, value);
  }
  const unlimited = slope > 1e-6;
  const mixed = live.length > 0 && !sameExpiry(live);
  const ZERO = 0.01;
  const roots: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const left = points[i] ?? 0;
    const right = points[i + 1] ?? left;
    const fa = pnl(left);
    const fb = pnl(right);
    if (Math.abs(fa) <= ZERO) roots.push(left);
    else if (Math.abs(fb) > ZERO && fa * fb < 0) roots.push(left + ((right - left) * fa) / (fa - fb));
    if (i === points.length - 2 && Math.abs(fb) <= ZERO) roots.push(right);
  }
  const last = points[points.length - 1] ?? 0;
  const end = pnl(last);
  if (unlimited && end < -ZERO) roots.push(last + -end / slope);
  return {
    unbounded: false,
    max_loss_usd: money(Math.max(0, -minP)),
    max_profit_usd: unlimited || mixed ? null : money(maxP),
    breakevens: [...new Set(roots.filter((n) => n > 0).map(price4))].sort((a, b) => a - b),
  };
}

function coverageError(legs: RiskLeg[], shares: number, allowShares: boolean): string | null {
  let stock = shares;
  for (const right of ["call", "put"] as const) {
    const subset = legs.filter((leg) => leg.right === right && Math.abs(leg.qty) > 1e-9);
    const shorts = subset.filter((leg) => leg.qty < 0).map((leg) => ({ ...leg, qty: -leg.qty }));
    const pool = subset.filter((leg) => leg.qty > 0).map((leg) => ({ ...leg }));
    shorts.sort((a, b) => b.expiration.localeCompare(a.expiration) || b.strike - a.strike);
    for (const short of shorts) {
      let need = short.qty;
      const candidates = pool.filter((leg) => leg.qty > 0 && leg.expiration >= short.expiration).sort((a, b) => a.expiration.localeCompare(b.expiration) || Math.abs(a.strike - short.strike) - Math.abs(b.strike - short.strike));
      for (const long of candidates) {
        const take = Math.min(long.qty, need);
        long.qty -= take;
        need -= take;
        if (need <= 1e-9) break;
      }
      if (need > 1e-6) {
        if (right === "call" && allowShares && Math.floor(stock / MULTIPLIER) + 1e-9 >= need) {
          stock -= need * MULTIPLIER;
          continue;
        }
        if (need < short.qty - 1e-6) {
          return `Short ${short.symbol} is ${short.qty} contracts and the covering longs only cover ${short.qty - need}. Each short contract needs its own long of the same type expiring the same day or later. A 2-short/1-long ratio is not defined risk.`;
        }
        return right === "call"
          ? `Naked short call ${short.symbol}. A short call needs a long call on the same underlying that expires on ${short.expiration} or later, or 100 shares already held per contract.`
          : `Naked short put ${short.symbol}. A short put needs a long put on the same underlying that expires on ${short.expiration} or later. Cash-secured and naked puts are rejected.`;
      }
    }
  }
  return null;
}

function heldQty(book: CoverBook, symbol: string): number {
  return book.positions.filter((row) => row.symbol.toUpperCase() === symbol).reduce((n, row) => n + row.qty, 0);
}

function expand(order: SpreadOrder): { ok: true; legs: Expanded[]; underlying: string } | { ok: false; error: string } {
  if (order.order_class === "mleg" && (order.legs.length < 2 || order.legs.length > 4)) {
    return { ok: false, error: "A multi-leg order needs 2 to 4 option legs. A covered call is a separate single short call." };
  }
  if (order.order_class === "simple" && order.legs.length !== 1) return { ok: false, error: "A single-leg option order has one contract. A spread uses order_class mleg." };
  if (!Number.isInteger(order.qty) || order.qty < 1 || order.qty > 100) return { ok: false, error: "qty is how many of the strategy to trade, a whole number from 1 to 100." };
  if (!isCents(order.limit_price) || Math.abs(order.limit_price) > 100_000) {
    return { ok: false, error: "limit_price is the net price in dollars and cents. Positive is a debit you pay. Negative is a credit you receive." };
  }
  const ratios = order.legs.map((leg) => leg.ratio_qty);
  if (ratios.some((ratio) => !Number.isInteger(ratio) || ratio < 1 || ratio > 4)) return { ok: false, error: "ratio_qty is a whole number from 1 to 4 on each leg." };
  const divisor = ratios.reduce((n, ratio) => gcd(n, ratio), 0);
  if (divisor !== 1) return { ok: false, error: `ratio_qty must be in simplest form. The greatest common divisor is ${divisor}. Alpaca rejects 2 and 4; send 1 and 2 and raise qty to ${order.qty * divisor}.` };
  const seen = new Set<string>();
  const legs: Expanded[] = [];
  let underlying = "";
  for (const leg of order.legs) {
    const symbol = leg.symbol.trim().toUpperCase();
    const occ = parseOcc(symbol);
    if (!occ) return { ok: false, error: `${leg.symbol} is not an OCC option symbol. Alpaca multi-leg orders cannot include shares. A covered call is one short call with position_intent sell_to_open while the shares are already held.` };
    if (!underlying) underlying = occ.underlying;
    else if (occ.underlying !== underlying) return { ok: false, error: `Multi-leg orders are one underlying. These legs mix ${underlying} and ${occ.underlying}.` };
    if (seen.has(symbol)) return { ok: false, error: `${symbol} is on more than one leg. Use ratio_qty instead of repeating it.` };
    seen.add(symbol);
    const buy = leg.side === "buy";
    if ((leg.position_intent.startsWith("buy")) !== buy) return { ok: false, error: `${symbol}: side ${leg.side} does not match position_intent ${leg.position_intent}.` };
    const contracts = order.qty * leg.ratio_qty;
    if (contracts > 100) return { ok: false, error: `${symbol} would trade ${contracts} contracts. The maximum is 100.` };
    legs.push({ symbol, right: rightOf(occ.kind), strike: occ.strike, expiration: occ.expiration, qty: buy ? contracts : -contracts, side: leg.side, intent: leg.position_intent, ratio_qty: leg.ratio_qty, contracts });
  }
  return { ok: true, legs, underlying };
}

function simulate(book: CoverBook, legs: Expanded[], underlying: string): RiskLeg[] {
  const qty = new Map<string, number>();
  for (const row of book.positions) {
    const occ = parseOcc(row.symbol);
    if (!occ || occ.underlying !== underlying) continue;
    const symbol = row.symbol.toUpperCase();
    qty.set(symbol, (qty.get(symbol) ?? 0) + row.qty);
  }
  for (const leg of legs) qty.set(leg.symbol, (qty.get(leg.symbol) ?? 0) + (leg.side === "buy" ? leg.contracts : -leg.contracts));
  const out: RiskLeg[] = [];
  for (const [symbol, signed] of qty) {
    if (Math.abs(signed) < 1e-9) continue;
    const occ = parseOcc(symbol);
    if (!occ) continue;
    out.push({ symbol, right: rightOf(occ.kind), strike: occ.strike, expiration: occ.expiration, qty: signed });
  }
  return out;
}

function storedLegs(legs: Expanded[]): SpreadLeg[] {
  return [...legs]
    .sort((a, b) => a.expiration.localeCompare(b.expiration) || a.strike - b.strike || a.symbol.localeCompare(b.symbol))
    .map((leg) => ({ symbol: leg.symbol, ratio_qty: leg.ratio_qty, side: leg.side, position_intent: leg.intent, expiration: leg.expiration, strike: leg.strike, right: leg.right }));
}

export function evaluateSpread(order: SpreadOrder, book: CoverBook, cap: number): RiskOutcome {
  const expanded = expand(order);
  if (!expanded.ok) return expanded;
  const { legs, underlying } = expanded;
  for (const leg of legs) {
    const held = heldQty(book, leg.symbol);
    if (leg.intent === "sell_to_close" && held + 1e-8 < leg.contracts) return { ok: false, error: held > 0 ? `Sell of ${leg.contracts} ${leg.symbol} is larger than the long position of ${held}.` : `No long ${leg.symbol} to close.` };
    if (leg.intent === "buy_to_close" && -held + 1e-8 < leg.contracts) return { ok: false, error: held < 0 ? `Buy of ${leg.contracts} ${leg.symbol} is larger than the short position of ${-held}.` : `No short ${leg.symbol} to close.` };
    if (leg.intent === "sell_to_open" && held > 1e-8) return { ok: false, error: `${leg.symbol} is already long. Close it with sell_to_close.` };
    if (leg.intent === "buy_to_open" && held < -1e-8) return { ok: false, error: `${leg.symbol} is already short. Close it with buy_to_close.` };
  }
  const opens = legs.filter((leg) => leg.intent.endsWith("to_open"));
  const closes = legs.filter((leg) => leg.intent.endsWith("to_close"));
  const openingShorts = opens.filter((leg) => leg.intent === "sell_to_open");
  if (order.order_class === "mleg" && openingShorts.length > 0) {
    const internal = coverageError(opens, 0, false);
    if (internal) {
      if (coverageError(opens, book.shares, true) == null) {
        return { ok: false, error: "A multi-leg order cannot use shares to cover a short call. Alpaca rejects an uncovered short and does not accept an equity leg. Send the covered call on its own: one short call with position_intent sell_to_open, while the account already holds 100 shares per contract." };
      }
      return { ok: false, error: `${internal} Alpaca also requires each short leg of an mleg to be covered by a long leg in the same order.` };
    }
  }
  const afterError = coverageError(simulate(book, legs, underlying), book.shares, true);
  if (afterError) return { ok: false, error: afterError };
  const debitCash = order.limit_price * MULTIPLIER * order.qty;
  const openPackage: RiskLeg[] = opens.map((leg) => ({ symbol: leg.symbol, right: leg.right, strike: leg.strike, expiration: leg.expiration, qty: leg.qty }));
  const closePackage: RiskLeg[] = closes.map((leg) => ({ symbol: leg.symbol, right: leg.right, strike: leg.strike, expiration: leg.expiration, qty: leg.intent === "sell_to_close" ? leg.contracts : -leg.contracts }));
  const call = openingShorts[0];
  const covered = closes.length === 0 && openingShorts.length === 1 && opens.length === 1 && call?.right === "call" && book.shares + 1e-8 >= call.contracts * MULTIPLIER;
  let strategy: OptionStructureName;
  let math: PackageMath;
  if (opens.length === 0) {
    strategy = nameStrategy(closePackage);
    math = { unbounded: false, max_loss_usd: money(Math.max(0, debitCash)), max_profit_usd: money(Math.max(0, -debitCash)), breakevens: [] };
  } else if (covered && call) {
    if (book.share_price == null || !(book.share_price > 0)) return { ok: false, error: "Couldn't price the shares covering this call, so the max loss is unknown. Refusing the covered call." };
    if (!(order.limit_price > 0)) return { ok: false, error: "A covered call is a single-leg sell at a positive per-share limit. The credit is that price, not a negative mleg limit." };
    strategy = "covered_call";
    const credit = order.limit_price;
    math = {
      unbounded: false,
      max_loss_usd: money(Math.max(0, (book.share_price - credit) * MULTIPLIER * call.contracts)),
      max_profit_usd: money((call.strike - book.share_price + credit) * MULTIPLIER * call.contracts),
      breakevens: [price4(Math.max(book.share_price - credit, 0.0001))],
    };
  } else if (closes.length === 0) {
    strategy = nameStrategy(openPackage);
    if (strategy === "long_call" || strategy === "long_put") return { ok: false, error: "A single long call or put uses symbol, side, contracts, and limit_price. Spreads use order_class mleg." };
    math = packageMath(openPackage, debitCash);
  } else {
    strategy = nameStrategy(openPackage);
    const intrinsic = packageMath(openPackage, 0);
    math = { unbounded: intrinsic.unbounded, max_loss_usd: money(intrinsic.max_loss_usd + Math.max(0, debitCash)), max_profit_usd: intrinsic.max_profit_usd, breakevens: packageMath(openPackage, debitCash).breakevens };
  }
  if (math.unbounded || !Number.isFinite(math.max_loss_usd)) return { ok: false, error: "This order has unlimited loss. A short call or put must be covered so max loss is a known amount." };
  const saved = storedLegs(legs);
  if (math.max_loss_usd > cap + 0.001) return { ok: false, error: `Max loss on this ${strategyLabel(strategy, saved)} is about $${math.max_loss_usd.toFixed(0)}, over the $${cap.toFixed(0)} paper per-order limit (ALPACA_PAPER_MAX_ORDER_USD).` };
  const named = opens.length === 0 ? nameStrategy(closePackage) : strategy;
  const spot = [...(opens.length === 0 ? closePackage : openPackage)].sort((a, b) => a.expiration.localeCompare(b.expiration) || a.strike - b.strike);
  return {
    ok: true,
    risk: {
      strategy: named === "custom_spread" && strategy === "covered_call" ? "covered_call" : named,
      underlying,
      expiration: spot[0]?.expiration ?? "",
      strike: spot[0]?.strike ?? 0,
      max_loss_usd: math.max_loss_usd,
      max_profit_usd: math.max_profit_usd,
      breakevens: math.breakevens,
      net_debit_usd: money(debitCash),
      order_class: order.order_class,
      legs: saved,
    },
  };
}

export function riskToOptions(risk: RiskReport, qty: number): OptionsStructure {
  return {
    kind: "spread_order",
    structure: risk.strategy,
    expiration: risk.expiration,
    strike: risk.strike,
    contracts: qty,
    premium_usd: risk.net_debit_usd,
    max_loss_usd: risk.max_loss_usd,
    breakeven: risk.breakevens[0] ?? risk.strike,
    breakevens: risk.breakevens,
    max_profit_usd: risk.max_profit_usd,
    legs: risk.legs,
    order_class: risk.order_class,
    net_limit: qty > 0 ? money(risk.net_debit_usd / MULTIPLIER / qty) : 0,
  };
}

export function readSpreadOrder(value: unknown): OptionsStructure | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.kind !== "spread_order" || !Array.isArray(body.legs) || body.legs.length < 1) return null;
  const num = (key: string) => (typeof body[key] === "number" && Number.isFinite(body[key] as number) ? (body[key] as number) : null);
  if (typeof body.structure !== "string" || !(body.structure in LABELS) || typeof body.expiration !== "string") return null;
  const legs: SpreadLeg[] = [];
  for (const raw of body.legs) {
    if (!raw || typeof raw !== "object") return null;
    const leg = raw as Record<string, unknown>;
    const intent = leg.position_intent;
    if (typeof leg.symbol !== "string" || (leg.side !== "buy" && leg.side !== "sell")) return null;
    if (intent !== "buy_to_open" && intent !== "buy_to_close" && intent !== "sell_to_open" && intent !== "sell_to_close") return null;
    if (leg.right !== "call" && leg.right !== "put") return null;
    if (typeof leg.expiration !== "string" || typeof leg.ratio_qty !== "number" || typeof leg.strike !== "number") return null;
    legs.push({ symbol: leg.symbol, ratio_qty: leg.ratio_qty, side: leg.side, position_intent: intent, expiration: leg.expiration, strike: leg.strike, right: leg.right });
  }
  const maxLoss = num("max_loss_usd");
  const premium = num("premium_usd");
  const strike = num("strike");
  const contracts = num("contracts");
  const breakeven = num("breakeven");
  if (maxLoss == null || premium == null || strike == null || contracts == null || breakeven == null) return null;
  return {
    structure: body.structure as OptionStructureName,
    expiration: body.expiration,
    strike,
    contracts,
    premium_usd: premium,
    max_loss_usd: maxLoss,
    breakeven,
    breakevens: Array.isArray(body.breakevens) ? body.breakevens.filter((n): n is number => typeof n === "number") : undefined,
    max_profit_usd: body.max_profit_usd == null ? null : num("max_profit_usd"),
    legs,
    order_class: body.order_class === "simple" ? "simple" : "mleg",
    net_limit: num("net_limit") ?? undefined,
  };
}

export interface HeldPosition {
  symbol: string;
  qty: number;
  side: string;
  avg_entry_price: number;
  current_price: number;
  market_value: number;
  unrealized_pl: number;
}

export interface StrategyGroup {
  id: string;
  strategy: OptionStructureName;
  label: string;
  underlying: string;
  legs: { symbol: string; side: "long" | "short"; qty: number; strike: number | null; expiration: string | null; right: OptionRight | "stock" }[];
  net_cost_usd: number;
  market_value_usd: number;
  unrealized_pl_usd: number;
  max_loss_usd: number | null;
  max_profit_usd: number | null;
  breakevens: number[];
}

interface Pool {
  position: HeldPosition;
  occ: NonNullable<ReturnType<typeof parseOcc>>;
  qty: number;
}

function asRisk(rows: Pool[]): RiskLeg[] {
  return rows.map((leg) => ({ symbol: leg.position.symbol.toUpperCase(), right: rightOf(leg.occ.kind), strike: leg.occ.strike, expiration: leg.occ.expiration, qty: leg.qty }));
}

function takeQty(pools: Pool[], symbol: string, qty: number): Pool | null {
  const hit = pools.find((leg) => leg.position.symbol.toUpperCase() === symbol && Math.abs(leg.qty) + 1e-9 >= qty);
  if (!hit || hit.qty === 0) return null;
  const piece = { ...hit, qty: Math.sign(hit.qty) * qty };
  hit.qty -= piece.qty;
  return piece;
}

function groupOf(underlying: string, pools: Pool[], stock: HeldPosition | null, shares: number): StrategyGroup | null {
  const risk = asRisk(pools);
  if (coverageError(risk, shares, shares > 0)) return null;
  const strategy: OptionStructureName = shares > 0 && risk.length === 1 && (risk[0]?.qty ?? 0) < 0 && risk[0]?.right === "call" ? "covered_call" : nameStrategy(risk);
  if (strategy === "long_call" || strategy === "long_put") return null;
  const debit = pools.reduce((n, leg) => n + leg.qty * leg.position.avg_entry_price * MULTIPLIER, 0);
  const math = packageMath(risk, debit);
  if (math.unbounded && strategy !== "covered_call") return null;
  const legs: StrategyGroup["legs"] = pools.map((leg) => ({
    symbol: leg.position.symbol,
    side: leg.qty < 0 ? "short" : "long",
    qty: Math.abs(leg.qty),
    strike: leg.occ.strike,
    expiration: leg.occ.expiration,
    right: rightOf(leg.occ.kind),
  }));
  let maxLoss: number | null = math.max_loss_usd;
  let maxProfit = math.max_profit_usd;
  let breakevens = math.breakevens;
  let net = debit;
  if (strategy === "covered_call" && stock && risk[0]) {
    const contracts = Math.abs(risk[0].qty);
    const basis = stock.avg_entry_price > 0 ? stock.avg_entry_price : stock.current_price;
    const credit = pools[0]?.position.avg_entry_price ?? 0;
    maxLoss = money(Math.max(0, (basis - credit) * MULTIPLIER * contracts));
    maxProfit = money((risk[0].strike - basis + credit) * MULTIPLIER * contracts);
    breakevens = [price4(Math.max(basis - credit, 0.0001))];
    net = basis * contracts * MULTIPLIER - credit * contracts * MULTIPLIER;
    legs.push({ symbol: stock.symbol, side: "long", qty: shares, strike: null, expiration: null, right: "stock" });
  }
  const frac = (leg: Pool) => Math.abs(leg.qty) / Math.max(Math.abs(leg.position.qty), 1e-9);
  return {
    id: `${underlying}:${strategy}:${legs.map((leg) => leg.symbol + ":" + leg.qty).join("+")}`,
    strategy,
    label: strategyLabel(strategy),
    underlying,
    legs,
    net_cost_usd: money(net),
    market_value_usd: money(pools.reduce((n, leg) => n + leg.position.market_value * frac(leg), 0) + (strategy === "covered_call" && stock ? stock.current_price * shares : 0)),
    unrealized_pl_usd: money(pools.reduce((n, leg) => n + leg.position.unrealized_pl * frac(leg), 0) + (strategy === "covered_call" && stock ? (stock.current_price - (stock.avg_entry_price || stock.current_price)) * shares : 0)),
    max_loss_usd: maxLoss,
    max_profit_usd: maxProfit,
    breakevens,
  };
}

export function groupStrategies(positions: HeldPosition[]): StrategyGroup[] {
  const pools: Pool[] = [];
  const stocks = new Map<string, HeldPosition>();
  for (const position of positions) {
    const occ = parseOcc(position.symbol);
    if (occ) {
      const qty = position.side === "short" ? -Math.abs(position.qty) : Math.abs(position.qty);
      if (qty !== 0) pools.push({ position, occ, qty });
    } else if (!position.symbol.includes("/") && position.side === "long" && position.qty > 0) stocks.set(position.symbol.toUpperCase(), position);
  }
  const by = new Map<string, Pool[]>();
  for (const leg of pools) {
    const list = by.get(leg.occ.underlying) ?? [];
    list.push(leg);
    by.set(leg.occ.underlying, list);
  }
  const groups: StrategyGroup[] = [];
  for (const [underlying, legs] of by) {
    const stock = stocks.get(underlying) ?? null;
    const live = () => legs.filter((leg) => Math.abs(leg.qty) > 1e-9);
    const whole = live();
    const wholeName = nameStrategy(asRisk(whole));
    if (whole.length >= 2 && wholeName !== "custom_spread" && !coverageError(asRisk(whole), 0, false)) {
      const group = groupOf(underlying, whole.map((leg) => ({ ...leg })), null, 0);
      if (group) {
        groups.push(group);
        continue;
      }
    }
    const pulled: Pool[][] = [];
    for (const expiration of [...new Set(live().map((leg) => leg.occ.expiration))]) {
      for (const kind of ["C", "P"] as const) {
        const bucket = live().filter((leg) => leg.occ.expiration === expiration && leg.occ.kind === kind);
        if (bucket.length !== 3) continue;
        const [low, mid, high] = [...bucket].sort((a, b) => a.occ.strike - b.occ.strike);
        if (!low || !mid || !high || !(low.qty > 0 && high.qty > 0 && mid.qty < 0)) continue;
        const width = Math.min(low.qty, high.qty, Math.floor(-mid.qty / 2));
        if (width < 1) continue;
        const piece = [takeQty(legs, low.position.symbol, width), takeQty(legs, mid.position.symbol, width * 2), takeQty(legs, high.position.symbol, width)].filter((leg): leg is Pool => Boolean(leg));
        if (piece.length === 3) pulled.push(piece);
      }
    }
    for (const short of [...live().filter((leg) => leg.qty < 0)]) {
      const long = live().filter((leg) => leg.qty > 0 && leg.occ.kind === short.occ.kind && leg.occ.expiration === short.occ.expiration && leg.position.symbol !== short.position.symbol).sort((a, b) => Math.abs(a.occ.strike - short.occ.strike) - Math.abs(b.occ.strike - short.occ.strike))[0];
      if (!long) continue;
      const width = Math.min(-short.qty, long.qty);
      const piece = [takeQty(legs, long.position.symbol, width), takeQty(legs, short.position.symbol, width)].filter((leg): leg is Pool => Boolean(leg));
      if (piece.length === 2) pulled.push(piece);
    }
    for (const short of [...live().filter((leg) => leg.qty < 0)]) {
      const long = live().filter((leg) => leg.qty > 0 && leg.occ.kind === short.occ.kind && leg.occ.expiration > short.occ.expiration).sort((a, b) => a.occ.expiration.localeCompare(b.occ.expiration))[0];
      if (!long) continue;
      const width = Math.min(-short.qty, long.qty);
      const piece = [takeQty(legs, long.position.symbol, width), takeQty(legs, short.position.symbol, width)].filter((leg): leg is Pool => Boolean(leg));
      if (piece.length === 2) pulled.push(piece);
    }
    for (const piece of pulled) {
      const group = groupOf(underlying, piece, null, 0);
      if (group) groups.push(group);
    }
    if (stock) {
      let sharesLeft = stock.qty;
      for (const short of live().filter((leg) => leg.qty < 0 && leg.occ.kind === "C")) {
        const need = -short.qty * MULTIPLIER;
        if (sharesLeft + 1e-8 < need) continue;
        const piece = takeQty(legs, short.position.symbol, -short.qty);
        if (!piece) continue;
        sharesLeft -= need;
        const group = groupOf(underlying, [piece], stock, need);
        if (group) groups.push(group);
      }
    }
  }
  return groups;
}
