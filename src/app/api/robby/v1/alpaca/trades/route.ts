import { getStockTrades } from "@/lib/robby/alpaca-market";
import { parseStockLatestQuery } from "@/lib/robby/alpaca-data-query";
import { robbyAlpacaMarketGet } from "@/lib/robby/alpaca-market-route";

/** Read-only latest stock trades. Never places an order. */
export async function GET(req: Request) {
  return robbyAlpacaMarketGet(req, parseStockLatestQuery, getStockTrades);
}
