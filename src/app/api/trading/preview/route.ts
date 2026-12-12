import { connection, NextResponse } from "next/server";
import { orderInput, previewOrder } from "@/lib/alpaca";
import { failure, guard, readJson } from "@/lib/trading-route";

/** Prices and checks an order without sending it. */
export async function POST(req: Request) {
  await connection();
  const denied = await guard(req, true);
  if (denied) return denied;
  try {
    const parsed = orderInput.safeParse(await readJson(req));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
    return NextResponse.json({ ok: true, preview: await previewOrder(parsed.data) });
  } catch (e) {
    return failure(e, "preview");
  }
}
