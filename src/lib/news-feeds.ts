import "server-only";
import { parseFeed, type RssItem } from "./rss";

/**
 * Free public news feeds, no account or key. Fixed addresses only: nothing from a request picks a URL.
 * Each feed is cached in memory for a few minutes so the minute-by-minute poll doesn't hammer them.
 */
export const NEWS_FEEDS = [
  { id: "marketwatch", name: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories" },
  { id: "cnbc", name: "CNBC", url: "https://www.cnbc.com/id/100003114/device/rss/rss.html" },
  { id: "cnbc-investing", name: "CNBC", url: "https://www.cnbc.com/id/15839069/device/rss/rss.html" },
  { id: "seekingalpha", name: "Seeking Alpha", url: "https://seekingalpha.com/market_currents.xml" },
  { id: "investing", name: "Investing.com", url: "https://www.investing.com/rss/news_25.rss" },
] as const;

export type FeedId = (typeof NEWS_FEEDS)[number]["id"];

export type FeedHeadline = {
  id: string;
  headline: string;
  summary: string | null;
  url: string | null;
  publisher: string;
  time: string | null;
};

export type FeedStatus = { id: FeedId; name: string; ok: boolean; count: number; newest: string | null; error?: string };

const CACHE_MS = 3 * 60_000;
const FAIL_RETRY_MS = 60_000;
const MAX_BYTES = 1_500_000;
const WINDOW_MS = 36 * 3_600_000;

type Entry = { at: number; ok: boolean; items: RssItem[]; error?: string };
const cache = new Map<FeedId, Entry>();

async function fetchFeed(feed: (typeof NEWS_FEEDS)[number]): Promise<Entry> {
  const hit = cache.get(feed.id);
  const now = Date.now();
  if (hit && now - hit.at < (hit.ok ? CACHE_MS : FAIL_RETRY_MS)) return hit;
  let entry: Entry;
  try {
    const res = await fetch(feed.url, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(8_000),
      headers: {
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
        "user-agent": "Mozilla/5.0 (compatible; MissionControlNews/1.0)",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("feed too large");
    const items = parseFeed(text, 25);
    if (items.length === 0) throw new Error("no items");
    entry = { at: now, ok: true, items };
  } catch (e) {
    const error = e instanceof Error ? (e.name === "TimeoutError" ? "timed out" : e.message) : "failed";
    // Keep showing the last good copy if there is one, but retry sooner.
    entry = hit?.ok ? { ...hit, at: now - CACHE_MS + FAIL_RETRY_MS, error } : { at: now, ok: false, items: [], error };
  }
  cache.set(feed.id, entry);
  return entry;
}

/** Recent headlines from every feed, plus how each feed did. One slow or blocked feed never holds up the rest. */
export async function getFeedNews(): Promise<{ news: FeedHeadline[]; feeds: FeedStatus[] }> {
  const since = Date.now() - WINDOW_MS;
  const results = await Promise.all(NEWS_FEEDS.map(async (feed) => ({ feed, entry: await fetchFeed(feed) })));
  const news: FeedHeadline[] = [];
  const byName = new Map<string, FeedStatus>();
  for (const { feed, entry } of results) {
    const recent = entry.items.filter((item) => !item.publishedAt || Date.parse(item.publishedAt) >= since);
    for (const item of recent) {
      news.push({
        id: `${feed.id}-${item.guid ?? item.url ?? item.title}`,
        headline: item.title,
        summary: item.summary,
        url: item.url,
        publisher: feed.name,
        time: item.publishedAt,
      });
    }
    const newest = recent.reduce<string | null>((m, i) => (i.publishedAt && (!m || i.publishedAt > m) ? i.publishedAt : m), null);
    // Publishers with two feeds (CNBC) report as one source.
    const prev = byName.get(feed.name);
    if (prev) {
      prev.ok = prev.ok || entry.ok;
      prev.count += recent.length;
      if (newest && (!prev.newest || newest > prev.newest)) prev.newest = newest;
      if (prev.ok) delete prev.error;
    } else {
      byName.set(feed.name, {
        id: feed.id,
        name: feed.name,
        ok: entry.ok,
        count: recent.length,
        newest,
        ...(entry.ok ? {} : { error: entry.error }),
      });
    }
  }
  return { news, feeds: [...byName.values()] };
}
