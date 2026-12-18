import "server-only";
import { missingAlpacaMessage, slotForRobbyAccount } from "@/lib/alpaca-accounts";
import { effectiveOrderCapUsd, AlpacaError, cancelOrder, closePosition, currentAlpacaSlot, getOrder, getOrderByClientOrderId, getOrders, hasAlpaca, longPosition, placeCryptoOrder, placeDefinedRiskOption, placeOrder, placePaperEquityOrder, placePaperMleg, tradingBaseUrl, withAlpacaSlot } from "@/lib/alpaca";
import { childStopIds } from "./equity-stop";
import { hasSupabase, isDemoMode } from "@/lib/env";
import { autonomousPaperBlock, type PaperOrderPlan } from "./autonomous";
import { RobbyError } from "./errors";
import { withBrokerResult, type EquityTicket } from "./equity-order";
import { orderPlacementAllowed } from "./order-guard";
import { sellBlockReason } from "./sell-guard";
import { getRobbyStore } from "./store";
import { tradeTicket, type TradeTicket } from "./trade-ticket";
import type { RobbyIdea } from "./types";

/** Throws before any order is sent when the session, the keys, or the size is not allowed. */
export async function assertCanSend(ticket: TradeTicket, email: string | null): Promise<void> {
  if (!orderPlacementAllowed({ demoMode: isDemoMode, hasSupabase, email })) {
    throw new RobbyError("Sign in on the dashboard to place an order.", 403);
  }
  if (!hasAlpaca()) {
    throw new RobbyError(missingAlpacaMessage(currentAlpacaSlot()), 503);
  }
  const max = effectiveOrderCapUsd();
  if (ticket.estimated_usd > max) {
    throw new RobbyError(`That's about $${ticket.estimated_usd.toFixed(0)}, over the $${max.toFixed(0)} per-order limit.`, 400);
  }
  if (ticket.side === "sell") {
    const reason = sellBlockReason(ticket, await longPosition(ticket.symbol));
    if (reason) throw new RobbyError(reason, 400);
  }
}

/** The only function in Robby that calls placeOrder. Chat, the external API, and sweeps do not. */
export async function placeConfirmedEquity(idea: RobbyIdea, email: string | null): Promise<RobbyIdea> {
  const slot = slotForRobbyAccount(idea.account);
  if (!slot) throw new RobbyError("This idea is advice only", 403);
  return withAlpacaSlot(slot, () => placeConfirmedOnSlot(idea, email));
}

async function placeConfirmedOnSlot(idea: RobbyIdea, email: string | null): Promise<RobbyIdea> {
  const ticket = tradeTicket(idea);
  if (!ticket) throw new RobbyError("This idea is advice only", 403);
  await assertCanSend(ticket, email);
  const store = getRobbyStore();
  let placed: Awaited<ReturnType<typeof placeOrder>>;
  try {
    placed = await sendTicket(ticket);
  } catch (error) {
    const reason = error instanceof AlpacaError ? error.message : "Alpaca did not accept the order.";
    const failed = withBrokerResult(
      idea,
      { id: idea.alpaca_order_id ?? "unsent", status: "rejected", filled_avg_price: null },
      new Date(),
    );
    const saved = await store.transition("approved", {
      ...failed,
      alpaca_order_id: null,
      alpaca_status: "rejected",
      failure_reason: reason.slice(0, 500),
    });
    return saved ?? { ...failed, alpaca_order_id: null, failure_reason: reason.slice(0, 500) };
  }

  const recorded = withBrokerResult(
    idea,
    { id: placed.id, status: placed.status, filled_avg_price: placed.filled_avg_price },
    new Date(),
  );
  const saved = await store.transition(idea.status, recorded);
  return saved ?? recorded;
}

function toEquityInput(ticket: EquityTicket) {
  if (ticket.type === "market") {
    return { symbol: ticket.symbol, side: ticket.side, type: "market" as const, notional: ticket.notional ?? undefined };
  }
  return {
    symbol: ticket.symbol,
    side: ticket.side,
    type: "limit" as const,
    qty: ticket.qty ?? undefined,
    limit_price: ticket.limit_price ?? undefined,
  };
}

async function sendTicket(ticket: TradeTicket) {
  if (ticket.instrument === "option") {
    return placeDefinedRiskOption({
      symbol: ticket.symbol,
      side: ticket.side,
      qty: ticket.contracts ?? 0,
      limit_price: ticket.limit_price ?? 0,
    });
  }
  if (ticket.instrument === "crypto") {
    return placeCryptoOrder({
      symbol: ticket.symbol,
      side: ticket.side,
      type: ticket.type,
      qty: ticket.qty ?? undefined,
      notional: ticket.notional ?? undefined,
      limit_price: ticket.limit_price ?? undefined,
    });
  }
  return placeOrder(toEquityInput(ticket));
}

/** Refuses unless this process is on the paper host, ALPACA_ENV is not live, and the kill switch is not off. */
export function assertAutonomousPaper(): void {
  const reason = autonomousPaperBlock({
    alpacaEnv: process.env.ALPACA_ENV,
    tradingBaseUrl: tradingBaseUrl(),
    killSwitch: process.env.ROBBY_AUTONOMOUS_PAPER,
    demoMode: isDemoMode,
  });
  if (reason) throw new RobbyError(reason, 403);
  if (!hasAlpaca()) {
    throw new RobbyError(missingAlpacaMessage(currentAlpacaSlot()), 503);
  }
}

function duplicateClientOrder(error: unknown): boolean {
  return error instanceof AlpacaError && /client_order_id/i.test(error.message);
}

/** Cancels open child stops and the rest of their bracket so a close can use the shares. */
export async function cancelChildStops(symbol: string): Promise<string[]> {
  assertAutonomousPaper();
  const ids = childStopIds(symbol, await getOrders());
  for (const id of ids) {
    try {
      await cancelOrder(id);
    } catch (error) {
      if (error instanceof AlpacaError && error.status < 500) continue;
      throw error;
    }
  }
  return ids;
}

/** Places one paper order. The idempotency key is Alpaca's client_order_id. */
export async function sendAutonomousTicket(plan: PaperOrderPlan, idempotencyKey: string) {
  assertAutonomousPaper();
  try {
    if (plan.cancels_stops) await cancelChildStops(plan.broker_symbol ?? plan.symbol);
    if (plan.liquidate && plan.instrument !== "option") {
      return await closePosition(plan.broker_symbol ?? plan.symbol);
    }
    if (plan.equity_order) {
      if (plan.qty == null) throw new RobbyError("This order needs a share quantity.", 400);
      return await placePaperEquityOrder(
        {
          symbol: plan.symbol,
          side: plan.side,
          spec: plan.equity_order,
          qty: plan.qty,
          limit_price: plan.limit_price,
          estimated_usd: plan.estimated_usd,
        },
        idempotencyKey,
      );
    }
    if (plan.options?.order_class === "mleg" && plan.options.legs && plan.limit_price != null && plan.contracts != null) {
      return await placePaperMleg(
        { qty: plan.contracts, limit_price: plan.limit_price, max_loss_usd: plan.options.max_loss_usd, legs: plan.options.legs },
        idempotencyKey,
      );
    }
    if (plan.options?.structure === "covered_call" && plan.limit_price != null) {
      const leg = plan.options.legs?.[0];
      return await placeDefinedRiskOption(
        {
          symbol: leg?.symbol ?? plan.symbol,
          side: "sell",
          qty: plan.contracts ?? leg?.ratio_qty ?? 1,
          limit_price: plan.limit_price,
          position_intent: "sell_to_open",
          risk_usd: plan.options.max_loss_usd,
        },
        idempotencyKey,
      );
    }
    if (plan.instrument === "option") {
      return await placeDefinedRiskOption(
        { symbol: plan.symbol, side: plan.side, qty: plan.contracts ?? 0, limit_price: plan.limit_price ?? 0 },
        idempotencyKey,
      );
    }
    if (plan.instrument === "crypto") {
      if (plan.type !== "market" && plan.type !== "limit") throw new RobbyError("Crypto orders are market or limit.", 400);
      return await placeCryptoOrder(
        {
          symbol: plan.symbol,
          side: plan.side,
          type: plan.type,
          qty: plan.qty ?? undefined,
          notional: plan.notional ?? undefined,
          limit_price: plan.limit_price ?? undefined,
        },
        idempotencyKey,
      );
    }
    if (plan.type !== "market" && plan.type !== "limit") throw new RobbyError("This stock order is missing its stop details.", 400);
    if (plan.type === "market") {
      return await placeOrder(
        {
          symbol: plan.symbol,
          side: plan.side,
          type: "market",
          qty: plan.qty ?? undefined,
          notional: plan.notional ?? undefined,
        },
        idempotencyKey,
        plan.time_in_force,
      );
    }
    return await placeOrder(
      {
        symbol: plan.symbol,
        side: plan.side,
        type: "limit",
        qty: plan.qty ?? undefined,
        limit_price: plan.limit_price ?? undefined,
      },
      idempotencyKey,
      plan.time_in_force,
    );
  } catch (error) {
    if (!duplicateClientOrder(error)) throw error;
    return getOrderByClientOrderId(idempotencyKey);
  }
}

/** Cancels one order on the paper account. Does nothing when the paper guard refuses. */
export async function cancelAutonomousPaperOrder(id: string) {
  assertAutonomousPaper();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new RobbyError("Unknown order", 400);
  const order = await getOrder(id);
  await cancelOrder(id);
  return { ...order, status: "canceled" };
}

/** Read working Alpaca orders and store a fill or a terminal failure. Does not place or cancel. */
export async function syncWorkingOrders(): Promise<void> {
  if (isDemoMode || !hasSupabase) return;
  const store = getRobbyStore();
  const ideas = await store.listIdeas(100);
  for (const idea of ideas) {
    if (idea.status !== "approved" || !idea.alpaca_order_id) continue;
    const slot = slotForRobbyAccount(idea.account);
    if (!slot || !hasAlpaca(slot)) continue;
    try {
      await withAlpacaSlot(slot, async () => {
        const order = await getOrder(idea.alpaca_order_id!);
        const next = withBrokerResult(idea, { id: order.id, status: order.status, filled_avg_price: order.filled_avg_price }, new Date());
        if (next.status !== idea.status || next.alpaca_status !== idea.alpaca_status || next.fill_price !== idea.fill_price) {
          await store.transition("approved", next);
        }
      });
    } catch (error) {
      console.error("[robby] order status", error instanceof Error ? error.message : "error");
    }
  }
}
