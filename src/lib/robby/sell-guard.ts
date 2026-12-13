export interface HeldPosition {
  qty: number;
  market_value: number;
}

export interface SellCheck {
  side: "buy" | "sell";
  qty: number | null;
  notional: number | null;
}

/**
 * A sell or trim may only close part of a long position. Null means the order is allowed.
 * Buys are not checked. A missing position, a short, or a size above the long is refused.
 */
export function sellBlockReason(order: SellCheck, position: HeldPosition | null): string | null {
  if (order.side !== "sell") return null;
  if (!position || position.qty <= 0) return "No open long position. This sell would open a short.";
  if (order.qty != null && order.qty > position.qty + 1e-8) {
    return `Sell of ${order.qty} is larger than the long position of ${position.qty}.`;
  }
  if (order.notional != null && order.notional > position.market_value + 0.01) {
    return `Sell of $${order.notional.toFixed(2)} is larger than the position value of $${position.market_value.toFixed(2)}.`;
  }
  return null;
}
