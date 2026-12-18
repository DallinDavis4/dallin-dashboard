import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { getBars, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { RANGES } from "@/lib/portfolio";
import { failure, guard } from "@/lib/trading-route";

const query = z.object({
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z.]{1,6}$/).default("SPY"),
  range: z.enum(RANGES).default("1D"),
});

/** Prices for one ticker over a range (free IEX feed). Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const params = new URL(req.url).searchParams;
  const picked = resolveAlpacaSlot(params.get("account"), undefined);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
  const parsed = query.safeParse({ symbol: params.get("symbol") ?? undefined, range: params.get("range") ?? undefined });
  if (!parsed.success) return NextResponse.json({ error: "Invalid ticker or range" }, { status: 400 });
  const { symbol, range } = parsed.data;
  return withAlpacaSlot(picked.slot, async () => {
    if (!hasAlpaca()) return NextResponse.json({ connected: false, symbol, range, bars: [] });
    try {
      return NextResponse.json({ connected: true, symbol, range, bars: await getBars(symbol, range) });
    } catch (e) {
      return failure(e, "bars");
    }
  });
}
