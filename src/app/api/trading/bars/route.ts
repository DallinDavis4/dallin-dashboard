import { connection, NextResponse } from "next/server";
import { barSymbol, getBars, hasAlpaca } from "@/lib/alpaca";
import { failure, guard } from "@/lib/trading-route";

export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const parsed = barSymbol.safeParse(new URL(req.url).searchParams.get("symbol") ?? "SPY");
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  if (!hasAlpaca()) return NextResponse.json({ connected: false, symbol: parsed.data, bars: [] });
  try {
    return NextResponse.json({ connected: true, symbol: parsed.data, bars: await getBars(parsed.data) });
  } catch (e) {
    return failure(e, "bars");
  }
}
