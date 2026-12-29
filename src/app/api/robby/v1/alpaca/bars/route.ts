import { getStockBars } from "@/lib/robby/alpaca-market";
import { parseStockBarsQuery } from "@/lib/robby/alpaca-data-query";
import { robbyAlpacaMarketGet } from "@/lib/robby/alpaca-market-route";

export const maxDuration = 30;

/** Read-only historical stock bars. One Alpaca page per request. Never places an order. */
export async function GET(req: Request) {
  return robbyAlpacaMarketGet(req, parseStockBarsQuery, getStockBars);
}
