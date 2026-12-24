"use client";

import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ago } from "@/components/dashboard/format";
import { useNow } from "@/components/dashboard/useNow";
import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import {
  filterNewsLeads,
  mergeNewsLeads,
  moversAsOf,
  needsAlphaVantageNews,
  NEWS_LEAD_FILTERS,
  newestNewsMs,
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
import { getNewsLeadsOpen, getNewsLeadsOpenServer, setNewsLeadsOpen, subscribeNewsLeadsOpen } from "./newsLeadsOpen";

type AvNewsBody = { error?: string; items?: AvNewsInput[] };
type MoversBody = {
  error?: string;
  lastUpdated?: string | null;
  topGainers?: MoverInput[];
  topLosers?: MoverInput[];
  mostActivelyTraded?: MoverInput[];
};
type AlpacaNewsBody = { error?: string; news?: AlpacaNewsInput[]; connected?: boolean; watchlist?: string[] };
type FeedsBody = {
  error?: string;
  market?: { items?: MarketNewsInput[]; error?: string | null; sources?: SourceRow[] };
  sec?: { items?: SecFilingInput[]; configured?: boolean; error?: string | null };
  holdings?: string[];
  watchlist?: string[];
};

type SourceRow = { name: string; ok: boolean; count: number };

const POLL_MS = 60_000;
/** Coming back to the tab or reopening the section reloads if the last load is older than this. */
const RELOAD_AFTER_MS = 30_000;
/** Past this, the newest headline line turns amber (overnight, weekends, holidays). */
const QUIET_AFTER_MS = 3 * 3_600_000;

function isoMs(ms: number): string {
  return new Date(ms).toISOString();
}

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
        <Badge className={SOURCE[item.source].className}>{item.source === "rss" ? (item.publisher ?? "Headlines") : SOURCE[item.source].label}</Badge>
        {item.leadLabel ? <Badge className="border-amber/40 text-amber">{item.leadLabel}</Badge> : null}
        {item.sentiment ? <Badge className={sentimentClass(item.sentiment)}>{item.sentiment}</Badge> : null}
        {item.holding ? <Badge className="border-amber/40 text-amber">Holding</Badge> : null}
        {item.watchlist && !item.holding ? <Badge className="border-cyan/40 text-cyan">Watchlist</Badge> : null}
        {item.symbols.map((symbol) => (
          <span key={symbol} className="rounded-sm border border-cyan/40 px-1 font-mono text-[10px] text-cyan">
            {symbol}
          </span>
        ))}
        <span className="label !text-[9px]">{[item.source === "rss" ? null : item.publisher, when].filter(Boolean).join(" · ")}</span>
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

/** One newsfeed: live Alpaca headlines, RSS headlines, SEC filings and Alpha Vantage movers. Collapsible. */
export function NewsLeads({ slot = null }: { slot?: AlpacaSlot | null }) {
  const now = useNow();
  const open = useSyncExternalStore(subscribeNewsLeadsOpen, getNewsLeadsOpen, getNewsLeadsOpenServer);
  const panelId = useId();
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [moversTime, setMoversTime] = useState<string | null>(null);
  const [sources, setSources] = useState<SourceRow[]>([]);
  const lastLoad = useRef(0);
  const busy = useRef(false);
  const [items, setItems] = useState<NewsLeadItem[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<NewsLeadFilter>("all");
  const [watchlist, setWatchlist] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      // Alpaca headlines load on every tab; without a picked book they use the default paper account's keys.
      const [movers, alpaca, feeds] = await Promise.all([
        readJson<MoversBody>("/api/trading/alphavantage/movers"),
        readJson<AlpacaNewsBody>(slot ? withAccountQuery("/api/trading/news", slot) : "/api/trading/news?book=robinhood"),
        readJson<FeedsBody>(slot ? withAccountQuery("/api/trading/feeds", slot) : "/api/trading/feeds?book=robinhood"),
      ]);
      const feedsOk = feeds.status < 400;
      const alpacaNews = alpaca.status < 400 ? (alpaca.body.news ?? []) : [];
      const marketCount = feedsOk ? (feeds.body.market?.items?.length ?? 0) : 0;
      // Alpha Vantage news shares 25 calls a day with movers and Robby, so it only fills in when nothing live came back.
      const avNews = needsAlphaVantageNews(alpacaNews.length + marketCount)
        ? await readJson<AvNewsBody>("/api/trading/alphavantage/news")
        : { status: 200, body: {} as AvNewsBody };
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
      setMoversTime(movers.status < 400 ? moversAsOf(movers.body.lastUpdated) : null);
      setSources([
        { name: "Alpaca", ok: alpaca.status < 400 && alpaca.body.connected !== false, count: alpacaNews.length },
        ...(feedsOk ? (feeds.body.market?.sources ?? []) : []),
      ]);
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
      setUpdatedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      lastLoad.current = Date.now();
      busy.current = false;
      setLoading(false);
    }
  }, [slot]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  // Checks every minute while the section is open and the tab is visible; catches up on return or reopen.
  useEffect(() => {
    if (!open) return;
    if (lastLoad.current && Date.now() - lastLoad.current > RELOAD_AFTER_MS) void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current > RELOAD_AFTER_MS) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [open, load]);

  const shown = items ? filterNewsLeads(items, filter) : null;
  const newest = items ? newestNewsMs(items) : 0;
  const headlineCount = items ? items.filter((item) => item.kind !== "lead").length : 0;
  const quiet = Boolean(newest && now && now - newest > QUIET_AFTER_MS);
  const updatedLabel = updatedAt && now ? `Updated ${ago(isoMs(updatedAt), now)}` : loading ? "Updating…" : null;

  return (
    <section className="glass hud p-4" aria-label="News and Leads">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setNewsLeadsOpen(!open)}
        >
          <ChevronDown
            className={cn("mt-0.5 size-4 shrink-0 text-cyan transition-transform", open ? "rotate-0" : "-rotate-90")}
            aria-hidden
          />
          <span className="min-w-0">
            <span className="block font-display text-[13px] font-semibold tracking-[0.22em] text-ink">NEWS &amp; LEADS</span>
            <span className="label mt-1 block !text-[9px]">
              {open
                ? "Alpaca · MarketWatch · CNBC · Seeking Alpha · Investing.com · SEC · checks every minute"
                : items
                  ? [`${headlineCount} headlines`, newest && now ? `newest ${ago(isoMs(newest), now)}` : null].filter(Boolean).join(" · ")
                  : "Loading…"}
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          {updatedLabel ? (
            <span className="label hidden !text-[9px] sm:inline" aria-live="polite">
              {updatedLabel}
            </span>
          ) : null}
          <button type="button" onClick={() => void load()} className="text-ink-faint hover:text-ink" aria-label="Refresh news and leads">
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </button>
        </div>
      </div>
      {open ? (
        <div id={panelId}>
          {updatedLabel ? <p className="label mt-1 !text-[9px] sm:hidden">{updatedLabel}</p> : null}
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
          {newest && now ? (
            <p className={cn("mt-2 text-[12px]", quiet ? "text-amber" : "text-ink-dim")}>
              Newest headline {ago(isoMs(newest), now)}
              {quiet ? ". The news wire is quiet right now (overnight, weekend, or holiday)." : ""}
              {moversTime ? ` · Movers as of ${moversTime}` : ""}
            </p>
          ) : moversTime ? (
            <p className="mt-2 text-[12px] text-ink-dim">Movers as of {moversTime}</p>
          ) : null}
          {sources.length > 0 ? (
            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-ink-faint" aria-label="News sources">
              {sources.map((row) => (
                <span key={row.name} className={row.ok ? undefined : "text-amber"} title={row.ok ? undefined : "Couldn't reach this source on the last check"}>
                  {row.name} {row.ok ? row.count : "offline"}
                </span>
              ))}
            </p>
          ) : null}
          {!items && !error ? <p className="label mt-3 animate-pulse">Loading news…</p> : null}
          {shown && shown.length === 0 ? <p className="mt-3 text-sm text-ink-faint">No headlines or leads in this window.</p> : null}
          {shown && shown.length > 0 ? (
            <ul className="scrollbar-thin mt-3 max-h-[32rem] space-y-3 overflow-y-auto pr-1">
              {shown.map((item) => (
                <FeedRow key={item.id} item={item} now={now} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
