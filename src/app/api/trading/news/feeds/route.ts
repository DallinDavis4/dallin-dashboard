import { connection, NextResponse } from "next/server";
import { getFeedNews } from "@/lib/news-feeds";
import { failure, guard } from "@/lib/trading-route";

/** Owner session. Headlines from public news feeds (MarketWatch, CNBC, Seeking Alpha, Investing.com). Read only. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  try {
    return NextResponse.json(await getFeedNews(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return failure(e, "news-feeds");
  }
}
