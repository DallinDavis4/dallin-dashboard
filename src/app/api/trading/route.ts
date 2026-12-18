import { connection, NextResponse } from "next/server";
import { missingAlpacaMessage, resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { getAccount, getClock, getOrders, getPositions, hasAlpaca, effectiveOrderCapUsd, tradingMode, withAlpacaSlot } from "@/lib/alpaca";
import { syncTradingCards } from "@/lib/trading-cards";
import { failure, guard } from "@/lib/trading-route";

export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), undefined);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
  return withAlpacaSlot(picked.slot, async () => {
    const mode = tradingMode();
    if (!hasAlpaca()) {
      return NextResponse.json({
        connected: false,
        mode,
        max_order_usd: effectiveOrderCapUsd(),
        paper_account: picked.slot,
        message: missingAlpacaMessage(picked.slot),
      });
    }
    try {
      const [account, positions, orders, clock] = await Promise.all([getAccount(), getPositions(), getOrders(), getClock()]);
      if (picked.slot === "100k") await syncTradingCards(mode, account, positions).catch((e) => console.error("[trading/cards]", e));
      return NextResponse.json({
        connected: true,
        mode,
        max_order_usd: effectiveOrderCapUsd(),
        paper_account: picked.slot,
        account,
        positions,
        orders,
        clock,
      });
    } catch (e) {
      return failure(e, "get");
    }
  });
}
