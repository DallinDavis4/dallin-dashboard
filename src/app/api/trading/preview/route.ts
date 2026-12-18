import { connection, NextResponse } from "next/server";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { optionOrderInput, orderInput, previewOptionOrder, previewOrder, withAlpacaSlot } from "@/lib/alpaca";
import { failure, guard, readJson } from "@/lib/trading-route";

/** Prices and checks an order without sending it. */
export async function POST(req: Request) {
  await connection();
  const denied = await guard(req, true);
  if (denied) return denied;
  try {
    const raw = await readJson(req);
    const body = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { account?: unknown }).account : undefined;
    const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), body);
    if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
    return await withAlpacaSlot(picked.slot, async () => {
    if ((raw as { asset?: unknown } | null)?.asset === "option") {
      const opt = optionOrderInput.safeParse(raw);
      if (!opt.success) return NextResponse.json({ error: opt.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
      return NextResponse.json({ ok: true, preview: await previewOptionOrder(opt.data) });
    }
    const parsed = orderInput.safeParse(raw);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
    return NextResponse.json({ ok: true, preview: await previewOrder(parsed.data) });
    });
  } catch (e) {
    return failure(e, "preview");
  }
}
