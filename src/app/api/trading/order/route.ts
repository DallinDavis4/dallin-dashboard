import { connection, NextResponse } from "next/server";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { cancelOrder, optionOrderInput, orderInput, placeOptionOrder, placeOrder, tradingMode, withAlpacaSlot } from "@/lib/alpaca";
import { getStore } from "@/lib/store";
import { failure, guard, readJson } from "@/lib/trading-route";

function slotOf(req: Request, raw: unknown) {
  const body = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { account?: unknown }).account : undefined;
  return resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), body);
}

/**
 * Sends an order. Only the Confirm button on the dashboard calls this: Jarvis can prepare an
 * order but has no tool that reaches this route.
 */
export async function POST(req: Request) {
  await connection();
  const denied = await guard(req, true);
  if (denied) return denied;
  try {
    const raw = await readJson(req);
    const picked = slotOf(req, raw);
    if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
    return await withAlpacaSlot(picked.slot, async () => {
    if ((raw as { asset?: unknown } | null)?.asset === "option") {
      const opt = optionOrderInput.safeParse(raw);
      if (!opt.success) return NextResponse.json({ error: opt.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
      const order = await placeOptionOrder(opt.data);
      await getStore()
        .postActivity(
          {
            source: "alpaca",
            kind: "update",
            title: `Option order sent: buy ${opt.data.qty} ${opt.data.symbol} at $${opt.data.limit_price}`,
            body: `${tradingMode() === "paper" ? "Paper" : "LIVE"} account. Status: ${order.status}.`,
            card_key: "trading-positions",
          },
          "alpaca",
        )
        .catch((e) => console.error("[trading/activity]", e));
      return NextResponse.json({ ok: true, order });
    }
    const parsed = orderInput.safeParse(raw);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
    const order = await placeOrder(parsed.data);
    const o = parsed.data;
    const amount = o.notional !== undefined ? `$${o.notional.toFixed(2)} of` : `${o.qty}`;
    await getStore()
      .postActivity(
        {
          source: "alpaca",
          kind: "update",
          title: `Order sent: ${o.side} ${amount} ${o.symbol}${o.type === "limit" ? ` at $${o.limit_price}` : ""}`,
          body: `${tradingMode() === "paper" ? "Paper" : "LIVE"} account. Status: ${order.status}.`,
          card_key: "trading-positions",
        },
        "alpaca",
      )
      .catch((e) => console.error("[trading/activity]", e));
    return NextResponse.json({ ok: true, order });
    });
  } catch (e) {
    return failure(e, "order");
  }
}

/** Cancels an open order (also behind a Confirm tap). */
export async function DELETE(req: Request) {
  await connection();
  const denied = await guard(req, true);
  if (denied) return denied;
  try {
    const raw = await readJson(req);
    const picked = slotOf(req, raw);
    if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
    const { id } = raw as { id?: unknown };
    await withAlpacaSlot(picked.slot, () => cancelOrder(String(id ?? "")));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return failure(e, "cancel");
  }
}
