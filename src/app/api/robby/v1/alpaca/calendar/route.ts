import { getMarketCalendar } from "@/lib/robby/alpaca-market";
import { parseCalendarQuery } from "@/lib/robby/alpaca-data-query";
import { robbyAlpacaMarketGet } from "@/lib/robby/alpaca-market-route";

/** Read-only US market calendar. Never places an order. */
export async function GET(req: Request) {
  return robbyAlpacaMarketGet(req, parseCalendarQuery, getMarketCalendar);
}
