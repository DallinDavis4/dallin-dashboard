import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { getBars, hasAlpaca } from "@/lib/alpaca";
import { failure, guard } from "@/lib/trading-route";

const symbolSchema = z.string().trim().toUpperCase().regex(/^[A-Z.]{1,6}$/);

/** Five minute prices for one ticker (free IEX feed). Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const parsed = symbolSchema.safeParse(new URL(req.url).searchParams.get("symbol") ?? "SPY");
  if (!parsed.success) return NextResponse.json({ error: "Invalid ticker" }, { status: 400 });
  if (!hasAlpaca()) return NextResponse.json({ connected: false, symbol: parsed.data, bars: [] });
  try {
    return NextResponse.json({ connected: true, symbol: parsed.data, bars: await getBars(parsed.data) });
  } catch (e) {
    return failure(e, "bars");
  }
}
