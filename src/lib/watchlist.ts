import "server-only";
import { cleanTickers } from "@/lib/feeds/parse";
import { getRobbyStore } from "@/lib/robby/store";
import { getStore } from "@/lib/store";

/**
 * The trading watchlist lives on the `trading-watchlist` card (`data.items`, a list of tickers), so Dallin, Jarvis
 * or an agent can change it like any other card. Until that card exists, the Week 3 names from
 * TRADING_PLAYBOOK.md are used.
 */
export const WATCHLIST_CARD_KEY = "trading-watchlist";
export const DEFAULT_WATCHLIST = ["AVGO", "PLTR", "HNGE", "META", "VST", "MSFT", "TSM"];

export async function getWatchlist(): Promise<string[]> {
  try {
    const snapshot = await getStore().getSnapshot({ activityLimit: 0, metricsLimit: 0 });
    const card = snapshot.cards.find((c) => c.key === WATCHLIST_CARD_KEY);
    const tickers = cleanTickers(card?.data?.items);
    if (tickers.length > 0) return tickers;
  } catch (e) {
    console.error("[watchlist]", e);
  }
  return DEFAULT_WATCHLIST;
}

/** Tickers held in the Robinhood accounts on Robby's latest portfolio snapshot (stocks and funds; no crypto or cash). */
export async function getRobinhoodHoldings(): Promise<string[]> {
  try {
    const snapshot = await getRobbyStore().latestSnapshot();
    const tickers = (snapshot?.accounts ?? [])
      .flatMap((a) => a.holdings)
      .filter((h) => h.asset_class !== "crypto" && h.asset_class !== "cash")
      .map((h) => h.ticker);
    return cleanTickers(tickers);
  } catch (e) {
    console.error("[watchlist] robinhood holdings", e);
    return [];
  }
}

/** `?book=robinhood` asks for the Robinhood view: holdings from Robby's snapshot instead of an Alpaca book. */
export function wantsRobinhood(req: Request): boolean {
  return new URL(req.url).searchParams.get("book") === "robinhood";
}
