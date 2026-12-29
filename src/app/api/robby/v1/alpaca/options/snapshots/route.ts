import { getOptionChainRaw } from "@/lib/robby/alpaca-market";
import { parseOptionSnapshotsQuery } from "@/lib/robby/alpaca-data-query";
import { robbyAlpacaMarketGet } from "@/lib/robby/alpaca-market-route";

/** Read-only raw option-chain snapshots with greeks and IV. Never places an order. */
export async function GET(req: Request) {
  return robbyAlpacaMarketGet(req, parseOptionSnapshotsQuery, getOptionChainRaw);
}
