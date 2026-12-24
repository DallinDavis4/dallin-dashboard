import "server-only";
import { parseCikMap, parseRss, parseSecSubmissions, safeUrl, type RssItem, type SecFiling } from "./parse";

/**
 * Free public feeds for News & Leads: market headlines over RSS (MarketWatch by default) and SEC EDGAR filings
 * for holdings and the watchlist. No keys. Results are cached per server instance to stay polite to both hosts.
 */

const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Free public RSS feeds, no keys or accounts. Each one that can't be reached is skipped and shown as offline. */
const DEFAULT_FEEDS = [
  "https://feeds.content.dowjones.io/public/rss/mw_topstories",
  "https://www.cnbc.com/id/100003114/device/rss/rss.html",
  "https://www.cnbc.com/id/15839069/device/rss/rss.html",
  "https://seekingalpha.com/market_currents.xml",
  "https://www.investing.com/rss/news_25.rss",
];

const MAX_FEEDS = 6;

/** `MARKET_NEWS_FEEDS`: up to 6 comma-separated RSS URLs. Defaults to MarketWatch, CNBC, Seeking Alpha and Investing.com. */
export function marketFeedUrls(): string[] {
  const raw = process.env.MARKET_NEWS_FEEDS?.trim();
  const list = raw ? raw.split(",").map((s) => safeUrl(s)).filter((u): u is string => Boolean(u)) : DEFAULT_FEEDS;
  return list.slice(0, MAX_FEEDS);
}

export function publisherFor(url: string): string {
  const host = new URL(url).hostname;
  if (/marketwatch|dowjones/.test(host)) return "MarketWatch";
  if (/(^|\.)cnbc\.com$/.test(host)) return "CNBC";
  if (/(^|\.)seekingalpha\.com$/.test(host)) return "Seeking Alpha";
  if (/(^|\.)investing\.com$/.test(host)) return "Investing.com";
  return host.replace(/^(www|feeds)\./, "");
}

/** How each publisher did on the last check. Publishers with two feeds (CNBC) report once. */
export type FeedSourceStatus = { name: string; ok: boolean; count: number };

export type MarketNewsItem = RssItem & { publisher: string };

export async function getMarketNews(): Promise<{ items: MarketNewsItem[]; error: string | null; sources: FeedSourceStatus[] }> {
  const urls = marketFeedUrls();
  const results = await Promise.allSettled(
    urls.map((url) =>
      cached(`rss:${url}`, 5 * 60_000, async () => {
        const res = await fetch(url, {
          headers: {
            Accept: "application/rss+xml, application/xml, text/xml",
            "User-Agent": "Mozilla/5.0 (compatible; MissionControlNews/1.0)",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) throw new Error(`feed ${res.status}`);
        const xml = (await res.text()).slice(0, 2_000_000);
        const publisher = publisherFor(url);
        return parseRss(xml, 20).map((item) => ({ ...item, publisher }));
      }),
    ),
  );
  const items = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const failed = results.filter((r) => r.status === "rejected");
  for (const r of failed) console.error("[feeds/rss]", (r as PromiseRejectedResult).reason);
  const byName = new Map<string, FeedSourceStatus>();
  results.forEach((r, i) => {
    const name = publisherFor(urls[i]!);
    const row = byName.get(name) ?? { name, ok: false, count: 0 };
    if (r.status === "fulfilled") {
      row.ok = true;
      row.count += r.value.length;
    }
    byName.set(name, row);
  });
  return {
    items,
    error: failed.length > 0 && items.length === 0 ? "Market headlines are unavailable right now." : null,
    sources: [...byName.values()],
  };
}

/**
 * SEC asks every automated client to name itself with a contact email in the User-Agent, e.g.
 * "Mission Control dashboard you@example.com". Without `SEC_USER_AGENT` the filings feed stays off.
 */
function secUserAgent(): string | null {
  const ua = process.env.SEC_USER_AGENT?.trim();
  return ua && /\S+@\S+\.\S+/.test(ua) && ua.length <= 200 ? ua : null;
}

export function hasSec(): boolean {
  return secUserAgent() !== null;
}

async function secJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": secUserAgent()!, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`sec ${res.status}`);
  return res.json();
}

const SEC_WINDOW_MS = 7 * 24 * 3600_000;
const SEC_MAX_TICKERS = 15;

/** Filings from the last 7 days for up to 15 tickers, 4 requests at a time (SEC allows 10 per second). */
export async function getSecFilings(tickers: string[]): Promise<{ items: SecFiling[]; configured: boolean; error: string | null }> {
  if (!hasSec()) return { items: [], configured: false, error: null };
  try {
    const ciks = await cached("sec:tickers", 24 * 3600_000, async () =>
      parseCikMap(await secJson("https://www.sec.gov/files/company_tickers.json")),
    );
    const wanted = tickers
      .map((t) => t.toUpperCase())
      .filter((t) => ciks.has(t))
      .slice(0, SEC_MAX_TICKERS);
    const since = Date.now() - SEC_WINDOW_MS;
    const items: SecFiling[] = [];
    let failures = 0;
    for (let i = 0; i < wanted.length; i += 4) {
      const batch = await Promise.allSettled(
        wanted.slice(i, i + 4).map((ticker) => {
          const cik = ciks.get(ticker)!;
          // Cache the parsed filings, not the raw document: submissions files run to megabytes.
          return cached(`sec:${cik}`, 30 * 60_000, async () =>
            parseSecSubmissions(
              await secJson(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`),
              ticker,
              cik,
              Date.now() - 2 * SEC_WINDOW_MS,
              20,
            ),
          ).then((filings) => filings.filter((f) => Date.parse(f.filedAt) >= since).slice(0, 5));
        }),
      );
      for (const r of batch) {
        if (r.status === "fulfilled") items.push(...r.value);
        else {
          failures++;
          console.error("[feeds/sec]", r.reason);
        }
      }
    }
    items.sort((a, b) => b.filedAt.localeCompare(a.filedAt));
    return { items, configured: true, error: failures > 0 && items.length === 0 ? "SEC filings are unavailable right now." : null };
  } catch (e) {
    console.error("[feeds/sec]", e);
    return { items: [], configured: true, error: "SEC filings are unavailable right now." };
  }
}
