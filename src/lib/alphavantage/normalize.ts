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
    case "RSI":
    case "SMA":
    case "EMA":
    case "BBANDS":
    case "ATR":
      return normalizeIndicator(fn, body, params);
    case "INSIDER_TRANSACTIONS":
      return normalizeInsider(body, params.symbol);
    case "INSTITUTIONAL_HOLDINGS":
      return normalizeInstitutional(body, params.symbol);
    case "CONGRESS_TRADES":
      return normalizeCongress(body, params.symbol);
    case "EARNINGS_ESTIMATES":
      return normalizeEstimates(body, params.symbol);
    case "EARNINGS_CALL_TRANSCRIPT":
      return normalizeTranscript(body, params);
    case "TREASURY_YIELD":
    case "FEDERAL_FUNDS_RATE":
    case "CPI":
    case "UNEMPLOYMENT":
    case "REAL_GDP":
      return normalizeMacro(fn, body, params);
    case "REALTIME_PUT_CALL_RATIO":
      return normalizePutCall(body, params.symbol);
    case "REALTIME_VOLUME_OPEN_INTEREST_RATIO":
      return normalizeVolumeOi(body, params.symbol);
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

function latestDates(series: Record<string, unknown>, limit: number): string[] {
  return Object.keys(series).sort().slice(-limit).reverse();
}

function trendOf(values: number[]): { latest: number | null; earliest: number | null; change: number | null; direction: string } {
  const latest = values[0] ?? null;
  const earliest = values.length > 0 ? values[values.length - 1] : null;
  if (latest == null || earliest == null) return { latest, earliest, change: null, direction: "unknown" };
  const change = latest - earliest;
  return { latest, earliest, change, direction: change > 0 ? "up" : change < 0 ? "down" : "flat" };
}

function normalizeIndicator(fn: AvFn, body: unknown, params: Record<string, string>): Norm {
  const root = record(body);
  const meta = record(root?.["Meta Data"]);
  const seriesKey = root ? Object.keys(root).find((key) => key.startsWith("Technical Analysis:")) : undefined;
  const series = seriesKey && root ? record(root[seriesKey]) : null;
  if (!series || Object.keys(series).length === 0) return { ok: false, error: "symbol_not_found", status: 404 };
  const readings: Record<string, unknown>[] = [];
  for (const date of latestDates(series, 10)) {
    const row = record(series[date]);
    if (!row) continue;
    if (fn === "BBANDS") {
      readings.push({
        date,
        upper: num(row["Real Upper Band"]),
        middle: num(row["Real Middle Band"]),
        lower: num(row["Real Lower Band"]),
      });
    } else {
      readings.push({ date, value: num(row[fn]) });
    }
  }
  const values = readings.flatMap((row) => {
    const value = fn === "BBANDS" ? row.middle : row.value;
    return typeof value === "number" ? [value] : [];
  });
  return {
    ok: true,
    data: {
      symbol: text(meta?.["1: Symbol"]) ?? params.symbol ?? null,
      indicator: fn,
      interval: params.interval ?? text(meta?.["4: Interval"]) ?? "daily",
      timePeriod: Number(params.time_period ?? meta?.["5: Time Period"] ?? 0) || null,
      lastRefreshed: text(meta?.["3: Last Refreshed"]),
      readings,
      trend: trendOf(values),
    },
  };
}

function insiderSide(code: string | null): string {
  if (code === "P" || code === "A") return "buy";
  if (code === "S" || code === "D") return "sell";
  return "other";
}

function normalizeInsider(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!Array.isArray(root?.data)) return { ok: false, error: "symbol_not_found", status: 404 };
  const rowsOut = root.data.flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const code = text(row.acquisition_or_disposal);
    return [{
      date: text(row.transaction_date),
      executive: text(row.executive),
      title: text(row.executive_title),
      shares: num(row.shares),
      sharePrice: num(row.share_price),
      code,
      side: insiderSide(code),
    }];
  });
  rowsOut.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  return { ok: true, data: { symbol: symbol ?? null, mode: "insider", rows: rowsOut.slice(0, 10) } };
}

function normalizeInstitutional(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.holdings)) return { ok: false, error: "symbol_not_found", status: 404 };
  const rowsOut = root.holdings.slice(0, 10).flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const changeType = text(row.change_type);
    return [{
      holder: text(row.holder_name),
      shares: num(row.shares_held),
      sharesChanged: num(row.shares_changed),
      changePercent: num(row.shares_changed_percentage),
      side: changeType === "increased" ? "buy" : changeType === "decreased" ? "sell" : "hold",
      lastReported: text(row.last_reported),
    }];
  });
  return {
    ok: true,
    data: {
      symbol: text(root.symbol) ?? symbol ?? null,
      mode: "institutional",
      holders: num(root.total_institutional_holders),
      ownershipPercent: num(root.total_institutional_ownership_percentage),
      rows: rowsOut,
    },
  };
}

function normalizeCongress(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.trades)) return { ok: false, error: "symbol_not_found", status: 404 };
  const rowsOut = root.trades.flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const side = (text(row.transaction_type) ?? "").toUpperCase();
    return [{
      date: text(row.transaction_date),
      politician: text(row.politician_canonical) ?? text(row.politician),
      chamber: text(row.chamber),
      party: text(row.party),
      side: side.includes("BUY") || side.includes("PURCHASE") ? "buy" : side.includes("SELL") || side.includes("SALE") ? "sell" : side.toLowerCase() || "other",
      amountMin: num(row.amount_min),
      amountMax: num(row.amount_max),
      filedDate: text(row.filed_date),
    }];
  });
  rowsOut.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  return { ok: true, data: { symbol: text(root.symbol) ?? symbol ?? null, mode: "congress", rows: rowsOut.slice(0, 10) } };
}

function normalizeEstimates(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.estimates)) return { ok: false, error: "symbol_not_found", status: 404 };
  const estimates = root.estimates.slice(0, 8).flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    return [{
      date: text(row.date),
      horizon: text(row.horizon),
      epsAverage: num(row.eps_estimate_average),
      epsHigh: num(row.eps_estimate_high),
      epsLow: num(row.eps_estimate_low),
      analystCount: num(row.eps_estimate_analyst_count),
      revenueAverage: num(row.revenue_estimate_average),
    }];
  });
  return { ok: true, data: { symbol: text(root.symbol) ?? symbol ?? null, estimates } };
}

function clip(textValue: string, max: number): string {
  if (textValue.length <= max) return textValue;
  return `${textValue.slice(0, max).trimEnd()}…`;
}

function normalizeTranscript(body: unknown, params: Record<string, string>): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.transcript)) return { ok: false, error: "symbol_not_found", status: 404 };
  const highlights: { speaker: string | null; title: string | null; sentiment: number | null; content: string }[] = [];
  let used = 0;
  for (const item of root.transcript) {
    if (highlights.length >= 8 || used >= 3500) break;
    const row = record(item);
    const content = text(row?.content);
    if (!row || !content) continue;
    const clipped = clip(content, 500);
    highlights.push({
      speaker: text(row.speaker),
      title: text(row.title),
      sentiment: num(row.sentiment),
      content: clipped,
    });
    used += clipped.length;
  }
  return {
    ok: true,
    data: {
      symbol: text(root.symbol) ?? params.symbol ?? null,
      quarter: text(root.quarter) ?? params.quarter ?? null,
      turns: root.transcript.length,
      truncated: highlights.length < root.transcript.length,
      highlights,
    },
  };
}

function normalizeMacro(fn: AvFn, body: unknown, params: Record<string, string>): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.data)) return { ok: false, error: "alpha_vantage_unexpected", status: 502 };
  const observations = root.data.slice(0, 12).flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    return [{ date: text(row.date), value: num(row.value) }];
  });
  return {
    ok: true,
    data: {
      indicator: fn,
      name: text(root.name),
      interval: text(root.interval) ?? params.interval ?? null,
      maturity: params.maturity ?? null,
      unit: text(root.unit),
      observations,
    },
  };
}

function normalizePutCall(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!root || (root.put_call_ratio_full_chain == null && !Array.isArray(root.put_call_ratio_by_expiration))) {
    return { ok: false, error: "symbol_not_found", status: 404 };
  }
  const byExpiration = Array.isArray(root.put_call_ratio_by_expiration)
    ? root.put_call_ratio_by_expiration.slice(0, 8).flatMap((item) => {
        const row = record(item);
        if (!row) return [];
        return [{ date: text(row.date), value: num(row.value) }];
      })
    : [];
  return {
    ok: true,
    data: {
      symbol: text(root.symbol) ?? symbol ?? null,
      metric: "put_call",
      putCallRatio: num(root.put_call_ratio_full_chain),
      byExpiration,
    },
  };
}

function normalizeVolumeOi(body: unknown, symbol: string | undefined): Norm {
  const root = record(body);
  if (!root || !Array.isArray(root.data)) return { ok: false, error: "symbol_not_found", status: 404 };
  const contracts = root.data.flatMap((item) => {
    const row = record(item);
    const ratio = num(row?.volume_open_interest_ratio);
    if (!row || ratio == null) return [];
    return [{
      contract: text(row.contractID),
      expiration: text(row.expiration),
      strike: num(row.strike),
      type: text(row.type),
      ratio,
    }];
  });
  contracts.sort((a, b) => b.ratio - a.ratio);
  const ratios = contracts.map((row) => row.ratio);
  const avg = ratios.length > 0 ? ratios.reduce((sum, value) => sum + value, 0) / ratios.length : null;
  return {
    ok: true,
    data: {
      symbol: text(root.symbol) ?? symbol ?? null,
      metric: "volume_oi",
      contracts: contracts.length,
      averageRatio: avg,
      highest: contracts.slice(0, 10),
    },
  };
}
