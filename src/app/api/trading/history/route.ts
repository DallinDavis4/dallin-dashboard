import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { getPortfolioHistory, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { RANGES } from "@/lib/portfolio";
import { failure, guard } from "@/lib/trading-route";

const rangeSchema = z.enum(RANGES).default("1D");

/** Account value over a range, for the portfolio chart. Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const url = new URL(req.url);
  const picked = resolveAlpacaSlot(url.searchParams.get("account"), undefined);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
  const parsed = rangeSchema.safeParse(url.searchParams.get("range") ?? undefined);
  if (!parsed.success) return NextResponse.json({ error: "Invalid range" }, { status: 400 });
  return withAlpacaSlot(picked.slot, async () => {
    if (!hasAlpaca()) return NextResponse.json({ connected: false, range: parsed.data, points: [], base: null });
    try {
      return NextResponse.json({ connected: true, range: parsed.data, ...(await getPortfolioHistory(parsed.data)) });
    } catch (e) {
      return failure(e, "history");
    }
  });
}
