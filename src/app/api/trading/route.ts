import { connection, NextResponse } from "next/server";
import { getAccount, getClock, getOrders, getPositions, hasAlpaca, effectiveOrderCapUsd, tradingMode } from "@/lib/alpaca";
import { syncTradingCards } from "@/lib/trading-cards";
import { failure, guard } from "@/lib/trading-route";

export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const mode = tradingMode();
  if (!hasAlpaca()) return NextResponse.json({ connected: false, mode, max_order_usd: effectiveOrderCapUsd() });
  try {
    const [account, positions, orders, clock] = await Promise.all([getAccount(), getPositions(), getOrders(), getClock()]);
    await syncTradingCards(mode, account, positions).catch((e) => console.error("[trading/cards]", e));
    return NextResponse.json({ connected: true, mode, max_order_usd: effectiveOrderCapUsd(), account, positions, orders, clock });
  } catch (e) {
    return failure(e, "get");
  }
}
