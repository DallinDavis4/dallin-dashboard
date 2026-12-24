export type NewsLeadSource = "alpaca" | "alphavantage" | "rss" | "sec";
export type NewsLeadKind = "news" | "lead" | "filing";
export type SentimentTone = "bullish" | "bearish" | "neutral";

export type AlpacaNewsInput = {
  id: string;
  headline: string;
  summary?: string;
  source?: string;
  url: string | null;
  symbols?: string[];
  created_at?: string;
  holding?: boolean;
  watchlist?: boolean;
};

export type MarketNewsInput = {
  title: string;
  url: string | null;
  summary: string | null;
  publishedAt: string | null;
  publisher: string;
};

export type SecFilingInput = {
  ticker: string;
  form: string;
  label: string;
  filedAt: string;
  url: string;
  accession: string;
  description: string | null;
};

export type AvNewsInput = {
  title: string;
  url: string | null;
  source: string | null;
  timePublished: string | null;
  overallSentimentLabel: string | null;
};

export type MoverInput = {
  ticker: string | null;
  price: number | null;
  changeAmount: number | null;
  changePercent: number | null;
};

export type NewsLeadItem = {
  id: string;
  kind: NewsLeadKind;
  headline: string;
  summary: string | null;
  url: string | null;
  source: NewsLeadSource;
  publisher: string | null;
  time: string | null;
  sentiment: SentimentTone | null;
  symbols: string[];
  holding: boolean;
  watchlist: boolean;
  leadLabel: string | null;
};

export function sentimentTone(label: string | null | undefined): SentimentTone | null {
  if (!label) return null;
  if (/bear/i.test(label)) return "bearish";
  if (/bull/i.test(label)) return "bullish";
  return "neutral";
}

export function feedTimeMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(raw.trim());
  const iso = compact ? `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z` : raw;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function headlineKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function money(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
}

function signedPct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const body = Math.abs(n).toFixed(2);
  if (n > 0) return `+${body}%`;
  if (n < 0) return `−${body}%`;
  return `${body}%`;
}

function moverHeadline(row: MoverInput): string {
  const ticker = row.ticker ?? "—";
  return `${ticker}  ${money(row.price)}  ${signedPct(row.changePercent)}`;
}

function moverSentiment(change: number | null): SentimentTone {
  if (change == null || change === 0) return "neutral";
  return change > 0 ? "bullish" : "bearish";
}

/** Top movers as lead rows, then a single news list with duplicate headlines dropped. */
export function mergeNewsLeads(input: {
  alpacaNews?: AlpacaNewsInput[] | null;
  avNews?: AvNewsInput[] | null;
  movers?: { topGainers?: MoverInput[]; topLosers?: MoverInput[]; mostActivelyTraded?: MoverInput[] } | null;
  marketNews?: MarketNewsInput[] | null;
  secFilings?: SecFilingInput[] | null;
  holdings?: string[] | null;
  watchlist?: string[] | null;
}): NewsLeadItem[] {
  const held = new Set((input.holdings ?? []).map((s) => s.toUpperCase()));
  const watched = new Set((input.watchlist ?? []).map((s) => s.toUpperCase()));
  const leads: NewsLeadItem[] = [];
  const groups: [string, MoverInput[] | undefined][] = [
    ["Top gainer", input.movers?.topGainers],
    ["Top loser", input.movers?.topLosers],
    ["Most active", input.movers?.mostActivelyTraded],
  ];
  for (const [label, rows] of groups) {
    for (const row of (rows ?? []).slice(0, 4)) {
      if (!row.ticker) continue;
      leads.push({
        id: `lead-${label}-${row.ticker}`,
        kind: "lead",
        headline: moverHeadline(row),
        summary: null,
        url: null,
        source: "alphavantage",
        publisher: "Alpha Vantage",
        time: null,
        sentiment: moverSentiment(row.changePercent),
        symbols: [row.ticker],
        holding: held.has(row.ticker.toUpperCase()),
        watchlist: watched.has(row.ticker.toUpperCase()),
        leadLabel: label,
      });
    }
  }

  const news: NewsLeadItem[] = [];
  const seen = new Set<string>();

  for (const item of input.alpacaNews ?? []) {
    const key = headlineKey(item.headline);
    if (!item.headline || seen.has(key)) continue;
    seen.add(key);
    news.push({
      id: `alpaca-${item.id}`,
      kind: "news",
      headline: item.headline,
      summary: item.summary?.trim() ? item.summary : null,
      url: item.url,
      source: "alpaca",
      publisher: item.source?.trim() ? item.source : "Alpaca",
      time: item.created_at ?? null,
      sentiment: null,
      symbols: item.symbols ?? [],
      holding: Boolean(item.holding),
      watchlist: Boolean(item.watchlist),
      leadLabel: null,
    });
  }

  for (const item of input.avNews ?? []) {
    const key = headlineKey(item.title);
    if (!item.title || seen.has(key)) continue;
    seen.add(key);
    news.push({
      id: `av-${item.url ?? item.title}-${item.timePublished ?? ""}`,
      kind: "news",
      headline: item.title,
      summary: null,
      url: item.url,
      source: "alphavantage",
      publisher: item.source,
      time: item.timePublished,
      sentiment: sentimentTone(item.overallSentimentLabel) ?? "neutral",
      symbols: [],
      holding: false,
      watchlist: false,
      leadLabel: null,
    });
  }

  for (const item of input.marketNews ?? []) {
    const key = headlineKey(item.title);
    if (!item.title || seen.has(key)) continue;
    seen.add(key);
    news.push({
      id: `rss-${item.url ?? item.title}`,
      kind: "news",
      headline: item.title,
      summary: item.summary,
      url: item.url,
      source: "rss",
      publisher: item.publisher,
      time: item.publishedAt,
      sentiment: null,
      symbols: [],
      holding: false,
      watchlist: false,
      leadLabel: null,
    });
  }

  for (const item of input.secFilings ?? []) {
    const ticker = item.ticker.toUpperCase();
    news.push({
      id: `sec-${item.accession}`,
      kind: "filing",
      headline: `${ticker} filed ${item.form === "4" ? "Form 4" : item.form}: ${item.label}`,
      summary: item.description,
      url: item.url,
      source: "sec",
      publisher: "SEC EDGAR",
      time: item.filedAt,
      sentiment: null,
      symbols: [ticker],
      holding: held.has(ticker),
      watchlist: watched.has(ticker),
      leadLabel: null,
    });
  }

  news.sort((a, b) => feedTimeMs(b.time) - feedTimeMs(a.time));
  return [...leads, ...news];
}

export type NewsLeadFilter = "all" | "holdings" | "watchlist" | "bullish" | "bearish" | "filings";

export const NEWS_LEAD_FILTERS: { id: NewsLeadFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "holdings", label: "Holdings" },
  { id: "watchlist", label: "Watchlist" },
  { id: "bullish", label: "Bullish" },
  { id: "bearish", label: "Bearish" },
  { id: "filings", label: "SEC filings" },
];

/** Bullish and bearish only match rows that carry a sentiment (Alpha Vantage news and movers). */
export function filterNewsLeads(items: NewsLeadItem[], filter: NewsLeadFilter): NewsLeadItem[] {
  switch (filter) {
    case "holdings":
      return items.filter((i) => i.holding);
    case "watchlist":
      return items.filter((i) => i.watchlist);
    case "bullish":
    case "bearish":
      return items.filter((i) => i.sentiment === filter);
    case "filings":
      return items.filter((i) => i.kind === "filing");
    default:
      return items;
  }
}

/** Newest headline or filing time in the feed, as epoch ms. Lead rows have no time and are skipped. */
export function newestNewsMs(items: NewsLeadItem[]): number {
  let newest = 0;
  for (const item of items) {
    if (item.kind === "lead") continue;
    newest = Math.max(newest, feedTimeMs(item.time));
  }
  return newest;
}

/** Alpaca and the RSS feeds are live and free, so Alpha Vantage news (25 calls a day, shared) is only a fallback. */
export function needsAlphaVantageNews(liveHeadlines: number): boolean {
  return liveHeadlines === 0;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-23 16:15:59 US/Eastern" -> "Dec 23, 4:15 PM ET". Anything else comes back as null. */
export function moversAsOf(raw: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(raw?.trim() ?? "");
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return null;
  const hour24 = Number(m[4]);
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const zone = /eastern/i.test(raw ?? "") ? " ET" : "";
  return `${month} ${Number(m[3])}, ${hour}:${m[5]} ${hour24 < 12 ? "AM" : "PM"}${zone}`;
}
