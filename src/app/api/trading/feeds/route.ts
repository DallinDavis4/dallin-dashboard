import { connection, NextResponse } from "next/server";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { getPositions, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { getMarketNews, getSecFilings } from "@/lib/feeds";
import { guard } from "@/lib/trading-route";
import { getRobinhoodHoldings, getWatchlist, wantsRobinhood } from "@/lib/watchlist";

/** Owner session. Free public feeds for News & Leads: market headlines (RSS) and SEC filings. Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), undefined);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });

  const watchlist = await getWatchlist();
  const holdings = wantsRobinhood(req) ? await getRobinhoodHoldings() : await withAlpacaSlot(picked.slot, async () => {
    if (!hasAlpaca()) return [] as string[];
    try {
      // Options and crypto have no SEC filer; keep plain stock tickers only.
      return (await getPositions()).map((p) => p.symbol.toUpperCase()).filter((s) => /^[A-Z]{1,6}(\.[A-Z])?$/.test(s));
    } catch (e) {
      console.error("[trading/feeds] positions", e);
      return [] as string[];
    }
  });

  const [market, sec] = await Promise.all([getMarketNews(), getSecFilings([...new Set([...holdings, ...watchlist])])]);
  return NextResponse.json({ market, sec, holdings, watchlist });
}
