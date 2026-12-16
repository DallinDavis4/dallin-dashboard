import { avTimestamp, camelKey, httpUrl, parseAvScalar, parseCsv } from "./keys";
import type { AvFn, Norm } from "./types";

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function num(value: unknown): number | null {
  const parsed = parseAvScalar(value);
  return typeof parsed === "number" ? parsed : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

const OVERVIEW_STRINGS = new Set([
  "Symbol",
  "AssetType",
  "Name",
  "Description",
  "CIK",
  "Exchange",
  "Currency",
  "Country",
  "Sector",
  "Industry",
  "Address",
  "FiscalYearEnd",
  "LatestQuarter",
  "DividendDate",
  "ExDividendDate",
]);

export function normalizeAv(fn: AvFn, body: unknown, textBody: string | undefined, params: Record<string, string>): Norm {
  switch (fn) {
    case "GLOBAL_QUOTE":
      return normalizeQuote(body, params.symbol);
    case "OVERVIEW":
      return normalizeOverview(body, params.symbol);
    case "EARNINGS":
      return normalizeEarnings(body, params.symbol);
    case "EARNINGS_CALENDAR":
      return normalizeCalendar(textBody ?? "", params);
    case "NEWS_SENTIMENT":
      return normalizeNews(body, params);
    case "TOP_GAINERS_LOSERS":
      return normalizeMovers(body);
    case "TIME_SERIES_DAILY":
      return normalizeDaily(body, params.symbol);
    default:
      return { ok: false, error: "alpha_vantage_unexpected", status: 502 };
  }
}

function normalizeQuote(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  const quote = record(root?.["Global Quote"]);
  if (!quote || Object.keys(quote).length === 0) return { ok: false, error: "symbol_not_found", status: 404 };
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(quote)) {
    const name = camelKey(key);
    if (name === "symbol" || name === "latestTradingDay") data[name] = text(value);
    else data[name] = num(value);
  }
  if (!data.symbol) data.symbol = symbol ?? null;
  return { ok: true, data: { symbol: data.symbol, quote: data } };
}

function normalizeOverview(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!root || Object.keys(root).length === 0 || !text(root.Symbol)) return { ok: false, error: "symbol_not_found", status: 404 };
  const overview: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(root)) {
    const name = camelKey(key);
    if (OVERVIEW_STRINGS.has(key)) overview[name] = text(value);
    else overview[name] = typeof value === "string" || typeof value === "number" ? parseAvScalar(value) : value;
  }
  return { ok: true, data: { symbol: overview.symbol ?? symbol ?? null, overview } };
}

function rows(value: unknown, limit: number): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const out: Record<string, unknown> = {};
    for (const [key, cell] of Object.entries(row)) {
      out[camelKey(key)] = typeof cell === "string" || typeof cell === "number" ? parseAvScalar(cell) : cell;
    }
    return [out];
  });
}

function normalizeEarnings(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  const annual = rows(root?.annualEarnings, 20);
  const quarterly = rows(root?.quarterlyEarnings, 20);
  const reported = text(root?.symbol) ?? symbol ?? null;
  if (!reported || (annual.length === 0 && quarterly.length === 0 && !text(root?.symbol))) {
    return { ok: false, error: "symbol_not_found", status: 404 };
  }
  return { ok: true, data: { symbol: reported, annualEarnings: annual, quarterlyEarnings: quarterly } };
}

function normalizeCalendar(csv: string, params: Record<string, string>): Norm {
  const trimmed = csv.trim();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("[")) return { ok: false, error: "alpha_vantage_unexpected", status: 502 };
  const table = parseCsv(trimmed);
  if (table.length === 0) return { ok: true, data: calendarData(params, [], 0, false) };
  const headers = table[0].map((header) => camelKey(header));
  if (!headers.includes("symbol")) return { ok: false, error: "alpha_vantage_unexpected", status: 502 };
  const all = table.slice(1).map((cells) => {
    const row: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      const value = cells[index] ?? "";
      row[header] = header === "symbol" || header === "name" || header === "currency" || header.endsWith("Date") || header.endsWith("Ending") ? value : parseAvScalar(value);
    });
    return row;
  });
  all.sort((a, b) => String(a.reportDate ?? "").localeCompare(String(b.reportDate ?? "")));
  const capped = params.symbol ? all : all.slice(0, 100);
  return { ok: true, data: calendarData(params, capped, all.length, capped.length < all.length) };
}

function calendarData(params: Record<string, string>, earnings: Record<string, unknown>[], total: number, truncated: boolean): Record<string, unknown> {
  return {
    symbol: params.symbol ?? null,
    horizon: params.horizon ?? "3month",
    total,
    truncated,
    earnings,
  };
}

function normalizeNews(body: unknown, params: Record<string, string>): Norm {
  const root = record(body);
  const feed = root?.feed;
  if (!Array.isArray(feed)) return { ok: false, error: "alpha_vantage_unexpected", status: 502 };
  const cap = Math.min(50, Math.max(1, Number(params.limit ?? 15) || 15));
  const items = feed.slice(0, cap).flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const title = text(row.title);
    if (!title) return [];
    const tickerSentiment = Array.isArray(row.ticker_sentiment)
      ? row.ticker_sentiment.flatMap((entry) => {
          const ticker = record(entry);
          if (!ticker) return [];
          return [
            {
              ticker: text(ticker.ticker),
              relevanceScore: num(ticker.relevance_score),
              tickerSentimentScore: num(ticker.ticker_sentiment_score),
              tickerSentimentLabel: text(ticker.ticker_sentiment_label),
            },
          ];
        })
      : [];
    return [
      {
        title,
        url: httpUrl(row.url),
        source: text(row.source),
        timePublished: text(row.time_published) ? avTimestamp(String(row.time_published)) : null,
        overallSentimentScore: num(row.overall_sentiment_score),
        overallSentimentLabel: text(row.overall_sentiment_label),
        tickerSentiment,
      },
    ];
  });
  return {
    ok: true,
    data: {
      tickers: params.tickers ? params.tickers.split(",") : [],
      topics: params.topics ? params.topics.split(",") : [],
      items,
    },
  };
}

function moverList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const row = record(item);
    if (!row || !text(row.ticker)) return [];
    return [
      {
        ticker: text(row.ticker),
        price: num(row.price),
        changeAmount: num(row.change_amount),
        changePercent: num(row.change_percentage),
        volume: num(row.volume),
      },
    ];
  });
}

function normalizeMovers(body: unknown): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.top_gainers) || !Array.isArray(root.top_losers) || !Array.isArray(root.most_actively_traded)) {
    return { ok: false, error: "alpha_vantage_unexpected", status: 502 };
  }
  return {
    ok: true,
    data: {
      lastUpdated: text(root.last_updated),
      topGainers: moverList(root.top_gainers),
      topLosers: moverList(root.top_losers),
      mostActivelyTraded: moverList(root.most_actively_traded),
    },
  };
}

function normalizeDaily(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  const meta = record(root?.["Meta Data"]);
  const series = record(root?.["Time Series (Daily)"]);
  if (!series || Object.keys(series).length === 0) return { ok: false, error: "symbol_not_found", status: 404 };
  const bars = Object.keys(series)
    .sort()
    .slice(-100)
    .flatMap((date) => {
      const bar = record(series[date]);
      if (!bar) return [];
      return [
        {
          date,
          open: num(bar["1. open"]),
          high: num(bar["2. high"]),
          low: num(bar["3. low"]),
          close: num(bar["4. close"]),
          volume: num(bar["5. volume"]),
        },
      ];
    });
  return {
    ok: true,
    data: {
      symbol: text(meta?.["2. Symbol"]) ?? symbol ?? null,
      outputSize: "compact",
      lastRefreshed: text(meta?.["3. Last Refreshed"]),
      timeZone: text(meta?.["5. Time Zone"]),
      series: bars,
    },
  };
}
