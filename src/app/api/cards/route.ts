import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/store";
import { guard } from "@/lib/trading-route";

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("done"), key: z.string().min(1).max(200) }),
  z.object({ action: z.literal("remove"), key: z.string().min(1).max(200) }),
]);

/** Owner only: mark a card done, or remove it from the dashboard. */
export async function POST(req: Request) {
  await connection();
  const denied = await guard(req, true);
  if (denied) return denied;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  try {
    const store = getStore();
    if (parsed.data.action === "remove") {
      await store.deleteCard(parsed.data.key);
    } else {
      const { cards } = await store.getSnapshot({ activityLimit: 0, metricsLimit: 0 });
      if (!cards.some((c) => c.key === parsed.data.key)) return NextResponse.json({ error: "not found" }, { status: 404 });
      await store.upsertCard({ key: parsed.data.key, status: "done" }, "dallin");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[cards]", e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
