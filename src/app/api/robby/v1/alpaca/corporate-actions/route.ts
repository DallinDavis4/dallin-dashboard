import { getCorporateActions } from "@/lib/robby/alpaca-market";
import { parseCorporateActionsQuery } from "@/lib/robby/alpaca-data-query";
import { robbyAlpacaMarketGet } from "@/lib/robby/alpaca-market-route";

/** Read-only corporate actions. One Alpaca page per request. Never places an order. */
export async function GET(req: Request) {
  return robbyAlpacaMarketGet(req, parseCorporateActionsQuery, getCorporateActions);
}
