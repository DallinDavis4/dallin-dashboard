import { connection, NextResponse } from "next/server";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { getNews, getPositions, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { failure, guard } from "@/lib/trading-route";
import { getRobinhoodHoldings, getWatchlist, wantsRobinhood } from "@/lib/watchlist";

/** Today's news for Dallin's holdings, his watchlist and the wider market. Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), undefined);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
  const robinhood = wantsRobinhood(req);
  const [watchlist, rhHoldings] = await Promise.all([getWatchlist(), robinhood ? getRobinhoodHoldings() : Promise.resolve([])]);
  return withAlpacaSlot(picked.slot, async () => {
    if (!hasAlpaca()) return NextResponse.json({ connected: false, news: [], holdings: [], watchlist });
    try {
      // The Robinhood view uses Alpaca's news feed (same keys) for Robinhood holdings.
      const holdings = robinhood ? rhHoldings : (await getPositions()).map((p) => p.symbol);
      return NextResponse.json({ connected: true, news: await getNews(holdings, watchlist), holdings, watchlist });
    } catch (e) {
      return failure(e, "news");
    }
  });
}
