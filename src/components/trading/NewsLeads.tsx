"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/components/dashboard/format";
import { useNow } from "@/components/dashboard/useNow";
import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import {
  filterNewsLeads,
  mergeNewsLeads,
  NEWS_LEAD_FILTERS,
  type AlpacaNewsInput,
  type AvNewsInput,
  type MarketNewsInput,
  type MoverInput,
  type NewsLeadFilter,
  type NewsLeadItem,
  type NewsLeadSource,
  type SecFilingInput,
  type SentimentTone,
} from "@/lib/news-leads";
import { cn } from "@/lib/utils";

type AvNewsBody = { error?: string; items?: AvNewsInput[] };
type MoversBody = {
  error?: string;
  topGainers?: MoverInput[];
  topLosers?: MoverInput[];
  mostActivelyTraded?: MoverInput[];
};
type AlpacaNewsBody = { error?: string; news?: AlpacaNewsInput[]; connected?: boolean; watchlist?: string[] };
type FeedsBody = {
  error?: string;
  market?: { items?: MarketNewsInput[]; error?: string | null };
  sec?: { items?: SecFilingInput[]; configured?: boolean; error?: string | null };
  holdings?: string[];
  watchlist?: string[];
};

const SOURCE: Record<NewsLeadSource, { label: string; className: string }> = {
  alpaca: { label: "Alpaca", className: "border-cyan/40 text-cyan" },
  alphavantage: { label: "Alpha Vantage", className: "border-violet/40 text-violet" },
  rss: { label: "Headlines", className: "border-edge text-ink" },
  sec: { label: "SEC", className: "border-amber/40 text-amber" },
};

function explainAv(error: string | undefined, status: number): string | null {
  if (!error && status < 400) return null;
  if (error === "alpha_vantage_not_configured") return "Alpha Vantage is not configured, so movers and sentiment stay empty.";
  if (error === "alpha_vantage_cache_unavailable") return "Alpha Vantage cache is not ready yet.";
  if (error === "alpha_vantage_daily_limit") return "Today's Alpha Vantage requests are used. Cached rows still show.";
  if (error === "alpha_vantage_rate_limited") return "Alpha Vantage asked for a pause. Cached rows still show.";
  if (status === 401) return "Sign in to load market leads.";
  if (status >= 400) return "Market leads are unavailable right now.";
  return null;
}

async function readJson<T>(path: string): Promise<{ status: number; body: T }> {
  const res = await fetch(path, { cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, body };
}

function Badge({ children, className }: { children: string; className?: string }) {
  return (
    <span className={cn("rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.14em]", className ?? "border-edge text-ink-dim")}>
      {children}
    </span>
  );
}

function sentimentClass(tone: SentimentTone): string {
  if (tone === "bearish") return "border-red/50 text-red";
  if (tone === "bullish") return "border-green/40 text-green";
  return "border-edge text-ink-dim";
}

function FeedRow({ item, now }: { item: NewsLeadItem; now: number | null }) {
  const when = item.time && now ? ago(item.time.includes("T") && !item.time.endsWith("Z") ? `${item.time}Z` : item.time, now) : null;
  return (
    <li className="border-t border-white/10 pt-3 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge className={SOURCE[item.source].className}>{SOURCE[item.source].label}</Badge>
        {item.leadLabel ? <Badge className="border-amber/40 text-amber">{item.leadLabel}</Badge> : null}
        {item.sentiment ? <Badge className={sentimentClass(item.sentiment)}>{item.sentiment}</Badge> : null}
        {item.holding ? <Badge className="border-amber/40 text-amber">Holding</Badge> : null}
        {item.watchlist && !item.holding ? <Badge className="border-cyan/40 text-cyan">Watchlist</Badge> : null}
        {item.symbols.map((symbol) => (
          <span key={symbol} className="rounded-sm border border-cyan/40 px-1 font-mono text-[10px] text-cyan">
            {symbol}
          </span>
        ))}
        <span className="label !text-[9px]">{[item.publisher, when].filter(Boolean).join(" · ")}</span>
      </div>
      <h3 className={cn("mt-1 text-sm text-ink", item.kind === "lead" && "font-mono tabular-nums")}>
        {item.url ? (
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:text-cyan">
            {item.headline} <ExternalLink className="ml-0.5 inline size-3 text-ink-faint" />
          </a>
        ) : (
          item.headline
        )}
      </h3>
      {item.summary ? <p className="mt-0.5 text-[13px] leading-snug text-ink-dim">{item.summary}</p> : null}
    </li>
  );
}

/** One newsfeed for Alpaca headlines, Alpha Vantage sentiment, and top movers. */
export function NewsLeads({ slot = null }: { slot?: AlpacaSlot | null }) {
  const now = useNow();
  const [items, setItems] = useState<NewsLeadItem[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<NewsLeadFilter>("all");
  const [watchlist, setWatchlist] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [avNews, movers, alpaca, feeds] = await Promise.all([
        readJson<AvNewsBody>("/api/trading/alphavantage/news"),
        readJson<MoversBody>("/api/trading/alphavantage/movers"),
        readJson<AlpacaNewsBody>(slot ? withAccountQuery("/api/trading/news", slot) : "/api/trading/news?book=robinhood"),
        readJson<FeedsBody>(slot ? withAccountQuery("/api/trading/feeds", slot) : "/api/trading/feeds?book=robinhood"),
      ]);
      const feedsOk = feeds.status < 400;
      const alpacaNews = alpaca.status < 400 ? (alpaca.body.news ?? []) : [];
      const avItems = avNews.status < 400 ? (avNews.body.items ?? []) : [];
      const moverPack =
        movers.status < 400
          ? {
              topGainers: movers.body.topGainers,
              topLosers: movers.body.topLosers,
              mostActivelyTraded: movers.body.mostActivelyTraded,
            }
          : null;
      setItems(
        mergeNewsLeads({
          alpacaNews,
          avNews: avItems,
          movers: moverPack,
          marketNews: feedsOk ? feeds.body.market?.items : null,
          secFilings: feedsOk ? feeds.body.sec?.items : null,
          holdings: feedsOk ? feeds.body.holdings : null,
          watchlist: feedsOk ? feeds.body.watchlist : null,
        }),
      );
      setWatchlist((feedsOk ? feeds.body.watchlist : alpaca.body.watchlist) ?? []);
      const avNote = explainAv(avNews.body.error ?? movers.body.error, Math.max(avNews.status, movers.status));
      const alpacaNote = alpaca.status >= 400 && alpaca.status !== 401 ? (alpaca.body.error ?? "Alpaca news is unavailable right now.") : null;
      const feedNotes = feedsOk
        ? [
            feeds.body.market?.error ?? null,
            feeds.body.sec?.configured === false ? "SEC filings are off until SEC_USER_AGENT is set." : (feeds.body.sec?.error ?? null),
          ]
        : [feeds.status === 401 ? null : "Headlines and SEC filings are unavailable right now."];
      setNote([avNote, alpacaNote, ...feedNotes].filter(Boolean).join(" ") || null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [slot]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const shown = items ? filterNewsLeads(items, filter) : null;

  return (
    <section className="glass hud p-4" aria-label="News and Leads">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-display text-[13px] font-semibold tracking-[0.22em] text-ink">NEWS &amp; LEADS</div>
          <p className="label mt-1 !text-[9px]">
            {slot ? "Alpaca book · news, sentiment, headlines, SEC filings" : "Robinhood holdings · news, sentiment, headlines, SEC filings"}
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="text-ink-faint hover:text-ink" aria-label="Refresh news and leads">
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter news and leads">
        {NEWS_LEAD_FILTERS.map((f) => {
          const count = items ? filterNewsLeads(items, f.id).length : null;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "rounded-sm border px-2 py-1 font-display text-[9px] tracking-[0.16em] transition-colors",
                filter === f.id ? "border-cyan/60 bg-cyan/10 text-cyan" : "border-edge text-ink-dim hover:text-ink",
              )}
            >
              {f.label.toUpperCase()}
              {count != null ? <span className="ml-1 font-mono tabular-nums text-ink-faint">{count}</span> : null}
            </button>
          );
        })}
      </div>
      {filter === "watchlist" && watchlist.length > 0 ? (
        <p className="label mt-2 !text-[9px]">Watching: {watchlist.join(" · ")}</p>
      ) : null}
      {error ? <p className="mt-2 text-sm text-red">{error}</p> : null}
      {note ? <p className="mt-2 text-sm text-ink-dim">{note}</p> : null}
      {!items && !error ? <p className="label mt-3 animate-pulse">Loading news…</p> : null}
      {shown && shown.length === 0 ? <p className="mt-3 text-sm text-ink-faint">No headlines or leads in this window.</p> : null}
      {shown && shown.length > 0 ? (
        <ul className="scrollbar-thin mt-3 max-h-[32rem] space-y-3 overflow-y-auto pr-1">
          {shown.map((item) => (
            <FeedRow key={item.id} item={item} now={now} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
