import { connection, NextResponse } from "next/server";
import { getNews, getPositions, hasAlpaca } from "@/lib/alpaca";
import { failure, guard } from "@/lib/trading-route";

/** Today's news for Dallin's holdings and the wider market. Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  if (!hasAlpaca()) return NextResponse.json({ connected: false, news: [], holdings: [] });
  try {
    const holdings = (await getPositions()).map((p) => p.symbol);
    return NextResponse.json({ connected: true, news: await getNews(holdings), holdings });
  } catch (e) {
    return failure(e, "news");
  }
}
