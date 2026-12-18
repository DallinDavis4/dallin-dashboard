import "server-only";
import { alpacaEnvNames, isPaperLedger, paperCapForSlot, robbyAccountForSlot } from "@/lib/alpaca-accounts";
import { AlpacaError, currentAlpacaSlot, getPositions, longPosition, markPrice } from "@/lib/alpaca";
import { paperOrderCapUsd } from "@/lib/order-cap";
import {
  AUTO_LABEL,
  type AutonomousOrderBody,
  type CloseBody,
  instrumentForSymbol,
  type PaperOrderPlan,
  planClose,
  planDirectOrder,
  planSpreadOrder,
} from "./autonomous";
import type { CoverBook } from "./defined-risk";
import { parseOcc } from "./occ";
import { assertAutonomousPaper, cancelAutonomousPaperOrder, sendAutonomousTicket } from "./broker";
import { RobbyError } from "./errors";
import { withBrokerResult } from "./equity-order";
import { tradingDayClose } from "./expiry";
import { getRobbyStore, newId } from "./store";
import { tradeTicket } from "./trade-ticket";
import type { RobbyIdea } from "./types";

export interface AutonomousResult {
  idea: RobbyIdea | null;
  order: { id: string; status: string; symbol: string; side: string } | null;
  replay: boolean;
  risk?: { strategy: string; max_loss_usd: number; max_profit_usd: number | null; breakevens: number[] } | null;
}

function paperCap(): number {
  const slot = currentAlpacaSlot();
  const names = alpacaEnvNames(slot);
  return paperCapForSlot(slot, process.env[names.paperCap], paperOrderCapUsd);
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) return String((error as { code?: string }).code ?? "");
  return "";
}

function rethrowStore(error: unknown): never {
  const message = error instanceof Error ? error.message : "";
  if (errorCode(error) === "23514" && /source/i.test(message)) {
    throw new RobbyError(
      "Apply supabase/migrations/20261213143000_robby_auto_source.sql so autonomous paper orders can be recorded. Deploy does not apply it.",
      409,
    );
  }
  throw error;
}

function done(idea: RobbyIdea): boolean {
  return Boolean(idea.alpaca_order_id) || idea.status === "failed" || idea.status === "executed" || idea.status === "rejected" || idea.status === "expired";
}

function shell(plan: PaperOrderPlan, key: string, thesis: string | undefined, now: Date, sharePrice: number | null): RobbyIdea {
  const iso = now.toISOString();
  const reference = plan.instrument === "equity" && plan.side === "buy" && sharePrice != null && sharePrice >= 5 ? Math.round(sharePrice * 10000) / 10000 : null;
  return {
    id: newId(),
    client_key: key,
    source: "auto",
    ticker: plan.underlying,
    account: robbyAccountForSlot(currentAlpacaSlot()),
    call: plan.side,
    side: plan.side,
    amount_usd: plan.estimated_usd,
    order_type: plan.type,
    limit_price: plan.limit_price,
    thesis: thesis?.trim() || AUTO_LABEL,
    risks: plan.options?.legs
      ? `Autonomous paper order. No confirm tap. ${plan.options.structure}. Max loss $${plan.options.max_loss_usd.toFixed(2)}.`
      : plan.equity_order
        ? `Autonomous paper order. No confirm tap. ${plan.equity_order.order_class} ${plan.equity_order.type}.`
        : "Autonomous paper order. No confirm tap.",
    options: plan.options,
    equity_order: plan.equity_order ?? null,
    liquidate: plan.liquidate ?? null,
    reference_price: reference,
    expires_at: tradingDayClose(now).toISOString(),
    instrument: plan.instrument,
    occ_symbol: plan.instrument === "option" && plan.options?.order_class !== "mleg" ? plan.symbol : null,
    contracts: plan.contracts,
    order_qty: plan.qty,
    status: "approved",
    approval: null,
    approved_by: "robby",
    approved_at: iso,
    rejected_by: null,
    rejected_at: null,
    executed_at: null,
    fill_price: null,
    failure_reason: null,
    reported_at: null,
    alpaca_order_id: null,
    alpaca_status: null,
    created_at: iso,
    updated_at: iso,
  };
}

function planFromStored(idea: RobbyIdea): PaperOrderPlan | null {
  if (!isPaperLedger(idea.account) || (idea.side !== "buy" && idea.side !== "sell") || idea.order_type == null || idea.amount_usd == null) return null;
  if (idea.liquidate && (idea.side === "buy" || idea.side === "sell")) {
    return {
      instrument: idea.instrument === "crypto" ? "crypto" : idea.instrument === "option" ? "option" : "equity",
      symbol: idea.occ_symbol ?? idea.ticker,
      side: "sell",
      type: "market",
      qty: null,
      notional: null,
      limit_price: null,
      contracts: null,
      estimated_usd: idea.amount_usd,
      time_in_force: idea.instrument === "crypto" ? "gtc" : "day",
      underlying: idea.ticker,
      options: null,
      cancels_stops: true,
      liquidate: true,
      broker_symbol: idea.occ_symbol ?? idea.ticker,
    };
  }
  if (idea.options?.legs && idea.options.legs.length > 0 && idea.options.net_limit != null && (idea.side === "buy" || idea.side === "sell")) {
    return {
      instrument: "option",
      symbol: idea.options.order_class === "mleg" ? idea.ticker : (idea.occ_symbol ?? idea.options.legs[0]?.symbol ?? idea.ticker),
      side: idea.side,
      type: "limit",
      qty: idea.contracts,
      notional: null,
      limit_price: idea.options.net_limit,
      contracts: idea.contracts,
      estimated_usd: idea.amount_usd,
      time_in_force: "day",
      underlying: idea.ticker,
      options: idea.options,
    };
  }
  if (idea.instrument === "option" || idea.instrument === "crypto") {
    const ticket = tradeTicket(idea);
    if (!ticket) return null;
    return {
      instrument: ticket.instrument,
      symbol: ticket.symbol,
      side: ticket.side,
      type: ticket.type,
      qty: ticket.qty,
      notional: ticket.notional,
      limit_price: ticket.limit_price,
      contracts: ticket.contracts,
      estimated_usd: ticket.estimated_usd,
      time_in_force: ticket.time_in_force,
      underlying: idea.ticker,
      options: idea.options,
    };
  }
  if (idea.equity_order) {
    const spec = idea.equity_order;
    return {
      instrument: "equity",
      symbol: idea.ticker,
      side: idea.side,
      type: spec.type,
      qty: idea.order_qty,
      notional: null,
      limit_price: idea.limit_price,
      contracts: null,
      estimated_usd: idea.amount_usd,
      time_in_force: spec.time_in_force,
      underlying: idea.ticker,
      options: null,
      equity_order: spec,
    };
  }
  const qty = idea.order_qty;
  const marketNotional = idea.order_type === "market" && qty == null;
  return {
    instrument: "equity",
    symbol: idea.ticker,
    side: idea.side,
    type: idea.order_type === "limit" ? "limit" : "market",
    qty: marketNotional ? null : qty,
    notional: marketNotional ? idea.amount_usd : null,
    limit_price: idea.order_type === "limit" ? idea.limit_price : null,
    contracts: null,
    estimated_usd: idea.amount_usd,
    time_in_force: "day",
    underlying: idea.ticker,
    options: null,
  };
}

async function markFailed(idea: RobbyIdea, reason: string): Promise<RobbyIdea> {
  const next: RobbyIdea = {
    ...idea,
    status: "failed",
    failure_reason: reason.slice(0, 500),
    alpaca_status: "rejected",
    fill_price: null,
    executed_at: null,
    updated_at: new Date().toISOString(),
  };
  const saved = await getRobbyStore().transition(idea.status, next);
  return saved ?? next;
}

async function dispatch(idea: RobbyIdea, plan: PaperOrderPlan, key: string): Promise<RobbyIdea> {
  try {
    const order = await sendAutonomousTicket(plan, key);
    const next = withBrokerResult(idea, { id: order.id, status: order.status, filled_avg_price: order.filled_avg_price }, new Date());
    const saved = await getRobbyStore().transition(idea.status, next);
    return saved ?? next;
  } catch (error) {
    if (error instanceof RobbyError && (error.status === 403 || error.status === 503)) throw error;
    const reason = error instanceof AlpacaError ? error.message : "Alpaca did not accept the order.";
    return markFailed(idea, reason);
  }
}

async function lockNew(key: string, built: RobbyIdea): Promise<{ idea: RobbyIdea; replay: boolean }> {
  const store = getRobbyStore();
  const existing = await store.findByClientKey(key);
  if (existing) return { idea: existing, replay: true };
  try {
    return { idea: await store.insertIdea(built), replay: false };
  } catch (error) {
    if (errorCode(error) === "23505") {
      const again = await store.findByClientKey(key);
      if (again) return { idea: again, replay: true };
    }
    rethrowStore(error);
  }
}

function sameBook(account: RobbyIdea["account"]): void {
  if (!isPaperLedger(account)) throw new RobbyError("This idempotency key belongs to an advice idea. MCP and Individual are never sent.", 403);
  if (account !== robbyAccountForSlot(currentAlpacaSlot())) {
    throw new RobbyError("This idempotency key belongs to a different Alpaca paper account.", 409);
  }
}

async function sendLocked(locked: { idea: RobbyIdea; replay: boolean }, plan: PaperOrderPlan, key: string): Promise<AutonomousResult> {
  sameBook(locked.idea.account);
  if (done(locked.idea)) {
    return { idea: locked.idea, order: locked.idea.alpaca_order_id ? { id: locked.idea.alpaca_order_id, status: locked.idea.alpaca_status ?? locked.idea.status, symbol: plan.symbol, side: plan.side } : null, replay: true };
  }
  const sent = planFromStored(locked.idea) ?? plan;
  const idea = await dispatch(locked.replay ? { ...locked.idea, client_key: locked.idea.client_key ?? key } : locked.idea, sent, key);
  const options = sent.options;
  return {
    idea,
    order: idea.alpaca_order_id ? { id: idea.alpaca_order_id, status: idea.alpaca_status ?? idea.status, symbol: sent.options?.order_class === "mleg" ? sent.underlying : sent.symbol, side: sent.side } : null,
    replay: locked.replay,
    risk: options?.legs
      ? { strategy: options.structure, max_loss_usd: options.max_loss_usd, max_profit_usd: options.max_profit_usd ?? null, breakevens: options.breakevens ?? [] }
      : null,
  };
}

async function optionBook(underlying: string): Promise<CoverBook> {
  const positions = await getPositions();
  const book: CoverBook = { positions: [], shares: 0, share_price: null };
  for (const position of positions) {
    const occ = parseOcc(position.symbol);
    if (occ?.underlying === underlying) {
      const qty = position.side === "short" ? -Math.abs(position.qty) : Math.abs(position.qty);
      book.positions.push({ symbol: position.symbol.toUpperCase(), qty });
    } else if (!occ && position.symbol.toUpperCase() === underlying && position.side === "long" && position.qty > 0) {
      book.shares = position.qty;
      book.share_price = position.current_price > 0 ? position.current_price : null;
    }
  }
  if (book.shares > 0 && book.share_price == null) book.share_price = await markPrice(underlying, "equity");
  return book;
}

export async function submitSpread(body: AutonomousOrderBody): Promise<AutonomousResult> {
  assertAutonomousPaper();
  const legs = body.legs ?? (body.position_intent === "sell_to_open" && body.symbol
    ? [{ symbol: body.symbol, ratio_qty: 1, side: "sell" as const, position_intent: "sell_to_open" as const }]
    : null);
  if (!legs || body.limit_price == null) throw new RobbyError("A spread needs legs and limit_price. Positive is a debit. Negative is a credit.", 400);
  const occ = parseOcc(legs[0]?.symbol ?? "");
  if (!occ) throw new RobbyError("Each leg needs an OCC symbol.", 400);
  const planned = planSpreadOrder(
    { order_class: legs.length === 1 ? "simple" : "mleg", qty: body.qty ?? body.contracts ?? 1, limit_price: body.limit_price, legs },
    await optionBook(occ.underlying),
    paperCap(),
  );
  if (!planned.ok) throw new RobbyError(planned.error, 400);
  const locked = await lockNew(body.idempotency_key, shell(planned.plan, body.idempotency_key, body.thesis, new Date(), null));
  return sendLocked(locked, planned.plan, body.idempotency_key);
}

export async function submitAutonomousOrder(body: AutonomousOrderBody): Promise<AutonomousResult> {
  assertAutonomousPaper();
  if (body.legs || body.order_class === "mleg" || body.position_intent === "sell_to_open") return submitSpread(body);
  if (body.idea_id && !body.symbol && !body.legs) return executeIdea(body.idea_id, body.idempotency_key);
  if (!body.symbol || !body.side) throw new RobbyError("symbol and side are required, unless idea_id is set", 400);
  const instrument = body.instrument ?? instrumentForSymbol(body.symbol) ?? "equity";
  const needsPrice = instrument !== "option" && (body.type !== "limit" || instrument === "equity");
  const price = needsPrice ? await markPrice(body.symbol.toUpperCase(), instrument === "crypto" ? "crypto" : "equity") : null;
  const held = body.side === "sell" ? await longPosition(body.symbol) : null;
  const planned = planDirectOrder(
    {
      instrument: body.instrument,
      symbol: body.symbol,
      side: body.side,
      type: body.type,
      qty: body.qty,
      notional: body.notional,
      limit_price: body.limit_price,
      contracts: body.contracts,
      time_in_force: body.time_in_force,
      order_class: body.order_class,
      stop_price: body.stop_price,
      stop_limit_price: body.stop_limit_price,
      trail_price: body.trail_price,
      trail_percent: body.trail_percent,
      take_profit: body.take_profit,
    },
    { price, cap: paperCap(), held },
  );
  if (!planned.ok) throw new RobbyError(planned.error, 400);
  const now = new Date();
  const share = planned.plan.instrument === "equity" ? (planned.plan.limit_price ?? price) : null;
  const locked = await lockNew(body.idempotency_key, shell(planned.plan, body.idempotency_key, body.thesis, now, share));
  return sendLocked(locked, planned.plan, body.idempotency_key);
}

async function executeIdea(id: string, key: string): Promise<AutonomousResult> {
  const store = getRobbyStore();
  const idea = await store.getIdea(id);
  if (!idea) throw new RobbyError("Idea not found", 404);
  if (!isPaperLedger(idea.account)) throw new RobbyError("This idea is advice only. MCP and Individual are never sent.", 403);
  if (idea.account !== robbyAccountForSlot(currentAlpacaSlot())) {
    throw new RobbyError("This idea belongs to a different Alpaca paper account.", 409);
  }
  if (done(idea)) {
    return { idea, order: idea.alpaca_order_id ? { id: idea.alpaca_order_id, status: idea.alpaca_status ?? idea.status, symbol: idea.occ_symbol ?? idea.ticker, side: idea.side ?? "buy" } : null, replay: true };
  }
  if (idea.status !== "pending" && idea.status !== "approved") throw new RobbyError("Only a pending Alpaca paper idea can be sent this way.", 409);
  if (idea.client_key && idea.client_key !== key) throw new RobbyError("This idea already has a different idempotency key.", 409);
  const ticket = tradeTicket(idea);
  if (!ticket) throw new RobbyError("This idea is not an Alpaca paper equity, crypto, or single-leg option order.", 400);
  if (ticket.estimated_usd > paperCap() + 0.001) {
    throw new RobbyError(`That's about $${ticket.estimated_usd.toFixed(0)}, over the $${paperCap().toFixed(0)} paper per-order limit.`, 400);
  }
  if (ticket.instrument === "equity" && ticket.side === "buy") {
    const share = ticket.limit_price ?? (await markPrice(ticket.symbol, "equity"));
    if (share == null || share < 5) throw new RobbyError(share == null ? "Couldn't get a share price. Equity buys under $5 are refused, so a missing price is refused too." : "No equities under $5.", 400);
  }
  if (ticket.side === "sell") {
    const held = await longPosition(ticket.symbol);
    if (!held || (ticket.qty != null && ticket.qty > held.qty + 1e-8) || (ticket.notional != null && ticket.notional > held.market_value + 0.01)) {
      throw new RobbyError("This sell is larger than the open long, or there is no long. It would open a short.", 400);
    }
  }
  const now = new Date();
  const approved: RobbyIdea = {
    ...idea,
    source: "auto",
    client_key: idea.client_key ?? key,
    status: "approved",
    approved_by: idea.approved_by ?? "robby",
    approved_at: idea.approved_at ?? now.toISOString(),
    thesis: idea.thesis.trim() || AUTO_LABEL,
    updated_at: now.toISOString(),
  };
  let saved: RobbyIdea | null;
  try {
    saved = await store.transition(idea.status, approved);
  } catch (error) {
    rethrowStore(error);
  }
  if (!saved) throw new RobbyError("This idea changed. Refresh and try again.", 409);
  const plan = planFromStored(saved);
  if (!plan) throw new RobbyError("This idea is not an Alpaca paper equity, crypto, or single-leg option order.", 400);
  const ideaSent = await dispatch(saved, plan, key);
  return {
    idea: ideaSent,
    order: ideaSent.alpaca_order_id ? { id: ideaSent.alpaca_order_id, status: ideaSent.alpaca_status ?? ideaSent.status, symbol: plan.symbol, side: plan.side } : null,
    replay: false,
  };
}

export async function closeAutonomousPosition(input: CloseBody): Promise<AutonomousResult> {
  assertAutonomousPaper();
  if (input.legs && input.legs.length > 0) {
    return submitSpread({
      idempotency_key: input.idempotency_key,
      instrument: "option",
      order_class: "mleg",
      qty: input.qty ?? 1,
      limit_price: input.limit_price,
      legs: input.legs,
      thesis: input.thesis,
    });
  }
  if (!input.symbol) throw new RobbyError("symbol is required", 400);
  const symbol = input.symbol.trim().toUpperCase();
  const held = await longPosition(symbol);
  const kind = instrumentForSymbol(symbol);
  const price = held && held.market_value <= 0 && kind !== "option" && kind ? await markPrice(symbol, kind === "crypto" ? "crypto" : "equity") : null;
  const planned = planClose(symbol, { cap: paperCap(), held, limit_price: input.limit_price, price, broker_symbol: held?.symbol });
  if (!planned.ok) throw new RobbyError(planned.error, 400);
  const share = planned.plan.instrument === "equity" ? price : null;
  const locked = await lockNew(input.idempotency_key, shell(planned.plan, input.idempotency_key, AUTO_LABEL, new Date(), share));
  return sendLocked(locked, planned.plan, input.idempotency_key);
}

export async function cancelAutonomousOrder(id: string): Promise<AutonomousResult> {
  assertAutonomousPaper();
  let order: { id: string; status: string; symbol: string; side: string };
  try {
    const canceled = await cancelAutonomousPaperOrder(id);
    order = { id: canceled.id, status: canceled.status, symbol: canceled.symbol, side: canceled.side };
  } catch (error) {
    if (error instanceof RobbyError) throw error;
    const reason = error instanceof AlpacaError ? error.message : "Alpaca did not cancel the order.";
    throw new RobbyError(reason, error instanceof AlpacaError && error.status < 500 ? error.status : 502);
  }
  const store = getRobbyStore();
  const idea = await store.findByAlpacaOrderId(id);
  if (!idea || idea.status === "executed" || idea.status === "rejected" || idea.status === "expired") {
    return { idea, order, replay: false };
  }
  const next = withBrokerResult(idea, { id: order.id, status: "canceled", filled_avg_price: null }, new Date());
  const saved = await store.transition(idea.status, next);
  return { idea: saved ?? next, order, replay: false };
}
