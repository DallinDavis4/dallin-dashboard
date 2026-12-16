"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { ago } from "@/components/dashboard/format";
import { useNow } from "@/components/dashboard/useNow";
import { cn } from "@/lib/utils";

type Mover = {
  ticker: string | null;
  price: number | null;
  changeAmount: number | null;
  changePercent: number | null;
};

type MoversBody = {
  error?: string;
  fetched_at?: string;
  stale?: boolean;
  stale_reason?: string;
  topGainers?: Mover[];
  topLosers?: Mover[];
  mostActivelyTraded?: Mover[];
};

type NewsItem = {
  title: string;
  url: string | null;
  source: string | null;
  timePublished: string | null;
  overallSentimentLabel: string | null;
};

type NewsBody = {
  error?: string;
  fetched_at?: string;
  stale?: boolean;
  stale_reason?: string;
  items?: NewsItem[];
};

type QuoteBody = {
  error?: string;
  fetched_at?: string;
  stale?: boolean;
  stale_reason?: string;
  quote?: {
    price?: number | null;
    change?: number | null;
    changePercent?: number | null;
    open?: number | null;
    high?: number | null;
    low?: number | null;
    volume?: number | null;
    latestTradingDay?: string | null;
  };
};

type OverviewBody = {
  error?: string;
  fetched_at?: string;
  stale?: boolean;
  stale_reason?: string;
  overview?: Record<string, string | number | null>;
};

type UsageBody = {
  error?: string;
  used?: number;
  remaining?: number;
  limit?: number;
};

type Pack<T> = { status: number; body: T } | null;

const REASON: Record<string, string> = {
  rate_limited: "rate limit",
  daily_limit: "daily limit",
  upstream: "upstream miss",
  pace: "paced",
};

function explain(error: string | undefined, status: number): string {
  if (error === "alpha_vantage_daily_limit") return "Today's 25 requests are used. Cached rows still show.";
  if (error === "alpha_vantage_rate_limited") return "Alpha Vantage asked for a pause. Cached rows still show.";
  if (error === "symbol_not_found") return "No Alpha Vantage data for that symbol.";
  if (error === "invalid_symbol") return "Use a ticker like AAPL or BRK.B.";
  if (status === 401) return "Sign in to load market data.";
  return "Market data is unavailable right now.";
}

async function readJson<T>(path: string): Promise<{ status: number; body: T }> {
  const res = await fetch(path, { cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, body };
}

function money(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
}

function signed(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const body = Math.abs(n).toFixed(digits);
  if (n > 0) return `+${body}`;
  if (n < 0) return `−${body}`;
  return body;
}

function compactUsd(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return money(n);
}

function ratio(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function asPct(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  const value = Math.abs(n) <= 1 ? n * 100 : n;
  return `${value.toFixed(2)}%`;
}

function tone(n: number | null | undefined): string {
  if (n == null || n === 0) return "text-ink-dim";
  return n > 0 ? "text-green" : "text-red";
}

function sentimentClass(label: string | null): string {
  if (!label) return "border-edge text-ink-dim";
  if (/bear/i.test(label)) return "border-red/50 text-red";
  if (/bull/i.test(label)) return "border-green/40 text-green";
  return "border-edge text-ink-dim";
}

function Stamp({ iso, now, stale, reason }: { iso?: string; now: number | null; stale?: boolean; reason?: string }) {
  const age = iso && now ? ago(iso, now) : "—";
  const why = reason ? REASON[reason] : null;
  return (
    <span className={cn("font-mono text-[10px]", stale ? "text-amber" : "text-ink-faint")}>
      {stale ? `stale${why ? ` · ${why}` : ""} · ` : ""}
      {age}
    </span>
  );
}

function MoverTable({ title, rows }: { title: string; rows: Mover[] }) {
  const shown = rows.slice(0, 6);
  return (
    <div className="min-w-0">
      <div className="label !text-[9px]">{title}</div>
      {shown.length === 0 ? (
        <p className="mt-2 text-sm text-ink-faint">None.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {shown.map((row) => (
            <li key={`${title}-${row.ticker}`} className="flex items-baseline justify-between gap-2 font-mono text-xs">
              <span className="text-ink">{row.ticker}</span>
              <span className="text-ink-dim">{money(row.price)}</span>
              <span className={cn("tabular-nums", tone(row.changePercent))}>{signed(row.changePercent)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="label !text-[9px]">{label}</dt>
      <dd className="mt-0.5 truncate font-mono text-sm text-ink">{value}</dd>
    </div>
  );
}

/** Neutral market data. Not an Alpaca account and not a Robinhood account. Read only. */
export function MarketLeads() {
  const now = useNow();
  const fieldId = useId();
  const [usage, setUsage] = useState<Pack<UsageBody>>(null);
  const [movers, setMovers] = useState<Pack<MoversBody>>(null);
  const [news, setNews] = useState<Pack<NewsBody>>(null);
  const [symbol, setSymbol] = useState("");
  const [draft, setDraft] = useState("");
  const [quote, setQuote] = useState<Pack<QuoteBody>>(null);
  const [overview, setOverview] = useState<Pack<OverviewBody>>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [looking, setLooking] = useState(false);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const [usageRes, moversRes, newsRes] = await Promise.all([
        readJson<UsageBody>("/api/trading/alphavantage/usage"),
        readJson<MoversBody>("/api/trading/alphavantage/movers"),
        readJson<NewsBody>("/api/trading/alphavantage/news"),
      ]);
      setUsage(usageRes);
      setMovers(moversRes);
      setNews(newsRes);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSymbol = useCallback(async (ticker: string) => {
    setLooking(true);
    try {
      const q = encodeURIComponent(ticker);
      const [quoteRes, overviewRes] = await Promise.all([
        readJson<QuoteBody>(`/api/trading/alphavantage/quote?symbol=${q}`),
        readJson<OverviewBody>(`/api/trading/alphavantage/overview?symbol=${q}`),
      ]);
      setQuote(quoteRes);
      setOverview(overviewRes);
    } finally {
      setLooking(false);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void loadBoard(), 0);
    return () => clearTimeout(first);
  }, [loadBoard]);

  useEffect(() => {
    if (!symbol) return;
    const first = setTimeout(() => void loadSymbol(symbol), 0);
    return () => clearTimeout(first);
  }, [symbol, loadSymbol]);

  const blocked = [usage, movers, news].find((pack) => pack?.body.error === "alpha_vantage_not_configured" || pack?.body.error === "alpha_vantage_cache_unavailable");
  const missingKey = blocked?.body.error === "alpha_vantage_not_configured";
  const remaining = usage?.body.remaining;
  const limit = usage?.body.limit ?? 25;
  const usedWidth = remaining == null || limit === 0 ? 0 : Math.max(0, Math.min(100, (remaining / limit) * 100));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = draft.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,11}$/.test(next)) {
      setLookupError("Use a ticker like AAPL or BRK.B.");
      return;
    }
    setLookupError(null);
    setQuote(null);
    setOverview(null);
    setSymbol(next);
  }

  const overviewRow = overview?.body.overview;
  const quoteRow = quote?.body.quote;

  return (
    <section className="glass hud space-y-4 p-4" aria-label="Market data and leads">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-display text-[13px] font-semibold tracking-[0.22em] text-ink">MARKET DATA &amp; LEADS</div>
          <p className="label mt-1 !text-[9px]">Alpha Vantage · read only · shared by both accounts</p>
        </div>
        <div className="flex items-center gap-3">
          {usage?.status === 200 && remaining != null ? (
            <div className="text-right">
              <div className="label !text-[9px]">Requests left today</div>
              <div className="mt-1 flex items-center justify-end gap-2">
                <div className="h-1.5 w-16 overflow-hidden rounded-sm bg-black/40" aria-hidden>
                  <div className={cn("h-full", remaining === 0 ? "bg-red" : remaining <= 5 ? "bg-amber" : "bg-cyan")} style={{ width: `${usedWidth}%` }} />
                </div>
                <span className="font-mono text-xs tabular-nums text-ink">
                  {remaining}/{limit}
                </span>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => {
              void loadBoard();
              if (symbol) void loadSymbol(symbol);
            }}
            className="text-ink-faint hover:text-ink"
            aria-label="Refresh market data"
          >
            <RefreshCw className={cn("size-4", (loading || looking) && "animate-spin")} />
          </button>
        </div>
      </div>

      {missingKey ? (
        <p className="text-sm text-ink-dim">
          Alpha Vantage is not configured. Add <code className="font-mono text-ink">ALPHA_VANTAGE_API_KEY</code> in Vercel (Production), then redeploy.
        </p>
      ) : blocked?.body.error === "alpha_vantage_cache_unavailable" ? (
        <p className="text-sm text-ink-dim">
          The cache is not ready. Apply <code className="font-mono text-ink">supabase/migrations/20261216060000_alpha_vantage_cache.sql</code> in the Supabase SQL editor, then refresh.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="min-w-0 rounded-sm border border-edge/80 bg-black/20 p-3">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <span className="label">Movers</span>
              <Stamp iso={movers?.body.fetched_at} now={now} stale={movers?.body.stale} reason={movers?.body.stale_reason} />
            </div>
            {movers && movers.status >= 400 ? (
              <p className="text-sm text-ink-dim">{explain(movers.body.error, movers.status)}</p>
            ) : movers == null ? (
              <p className="label animate-pulse">Linking…</p>
            ) : (
              <div className="space-y-3">
                <MoverTable title="Top gainers" rows={movers.body.topGainers ?? []} />
                <MoverTable title="Top losers" rows={movers.body.topLosers ?? []} />
                <MoverTable title="Most active" rows={movers.body.mostActivelyTraded ?? []} />
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-sm border border-edge/80 bg-black/20 p-3">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <span className="label">News sentiment</span>
              <Stamp iso={news?.body.fetched_at} now={now} stale={news?.body.stale} reason={news?.body.stale_reason} />
            </div>
            {news && news.status >= 400 ? (
              <p className="text-sm text-ink-dim">{explain(news.body.error, news.status)}</p>
            ) : news == null ? (
              <p className="label animate-pulse">Linking…</p>
            ) : (news.body.items ?? []).length === 0 ? (
              <p className="text-sm text-ink-faint">No headlines in this window.</p>
            ) : (
              <ul className="scrollbar-thin max-h-80 space-y-3 overflow-y-auto pr-1">
                {(news.body.items ?? []).map((item) => (
                  <li key={`${item.url ?? item.title}-${item.timePublished ?? ""}`} className="space-y-1">
                    {item.url ? (
                      <a href={item.url} target="_blank" rel="noreferrer noopener" className="text-sm text-ink hover:text-cyan">
                        {item.title}
                      </a>
                    ) : (
                      <p className="text-sm text-ink">{item.title}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.14em]", sentimentClass(item.overallSentimentLabel))}>
                        {item.overallSentimentLabel ?? "Neutral"}
                      </span>
                      <span className="text-[11px] text-ink-faint">
                        {item.source ?? "Unknown"}
                        {item.timePublished ? ` · ${item.timePublished.replace("T", " ").slice(0, 16)}` : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-w-0 rounded-sm border border-edge/80 bg-black/20 p-3">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <span className="label">Symbol lookup</span>
              <Stamp iso={quote?.body.fetched_at ?? overview?.body.fetched_at} now={now} stale={quote?.body.stale || overview?.body.stale} reason={quote?.body.stale_reason ?? overview?.body.stale_reason} />
            </div>
            <form onSubmit={submit} className="flex gap-2">
              <label className="sr-only" htmlFor={fieldId}>
                Ticker
              </label>
              <input
                id={fieldId}
                value={draft}
                onChange={(e) => setDraft(e.target.value.toUpperCase())}
                maxLength={12}
                placeholder="AAPL"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-sm border border-edge bg-black/30 px-3 py-2 font-mono text-sm text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40"
              />
              <button type="submit" className="rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2 font-display text-[10px] tracking-[0.18em] text-cyan hover:bg-cyan/20">
                LOOK UP
              </button>
            </form>
            {lookupError ? <p className="mt-2 text-sm text-amber">{lookupError}</p> : null}
            {looking && quote == null ? <p className="label mt-3 animate-pulse">Pulling quote…</p> : null}
            {quote && quote.status >= 400 ? <p className="mt-3 text-sm text-ink-dim">{explain(quote.body.error, quote.status)}</p> : null}
            {quoteRow ? (
              <div className="mt-3">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-2xl tabular-nums text-ink">{money(quoteRow.price)}</span>
                  <span className={cn("font-mono text-sm tabular-nums", tone(quoteRow.change))}>
                    {signed(quoteRow.change)} ({signed(quoteRow.changePercent)}%)
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-ink-faint">
                  {quoteRow.latestTradingDay ? `Session ${quoteRow.latestTradingDay}` : "Last quote"}
                  {quoteRow.volume != null ? ` · vol ${quoteRow.volume.toLocaleString("en-US")}` : ""}
                </p>
              </div>
            ) : null}
            {overview && overview.status >= 400 && overview.body.error !== quote?.body.error ? (
              <p className="mt-3 text-sm text-ink-dim">{explain(overview.body.error, overview.status)}</p>
            ) : null}
            {overviewRow ? (
              <div className="mt-3 space-y-3">
                <div>
                  <div className="text-sm text-ink">{typeof overviewRow.name === "string" ? overviewRow.name : symbol}</div>
                  <p className="text-[11px] text-ink-faint">
                    {[overviewRow.sector, overviewRow.industry].filter((part) => typeof part === "string" && part).join(" · ") || "Fundamentals"}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-2">
                  <Fact label="Market cap" value={compactUsd(overviewRow.marketCapitalization)} />
                  <Fact label="P/E" value={ratio(overviewRow.peRatio)} />
                  <Fact label="EPS" value={ratio(overviewRow.eps)} />
                  <Fact label="Div yield" value={asPct(overviewRow.dividendYield)} />
                  <Fact label="Beta" value={ratio(overviewRow.beta)} />
                  <Fact label="Target" value={money(typeof overviewRow.analystTargetPrice === "number" ? overviewRow.analystTargetPrice : null)} />
                  <Fact label="52w high" value={money(typeof overviewRow["52WeekHigh"] === "number" ? overviewRow["52WeekHigh"] : null)} />
                  <Fact label="52w low" value={money(typeof overviewRow["52WeekLow"] === "number" ? overviewRow["52WeekLow"] : null)} />
                </dl>
                {typeof overviewRow.description === "string" ? <p className="line-clamp-3 text-xs text-ink-dim">{overviewRow.description}</p> : null}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
