import { getOptionQuotes } from "@/lib/robby/alpaca-market";
import { parseOptionQuotesQuery } from "@/lib/robby/alpaca-data-query";
import { robbyAlpacaMarketGet } from "@/lib/robby/alpaca-market-route";

/** Read-only latest option quotes. Never places an order. */
export async function GET(req: Request) {
  return robbyAlpacaMarketGet(req, parseOptionQuotesQuery, getOptionQuotes);
}
