"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { cn } from "@/lib/utils";

type NewsItem = {
  id: string;
  headline: string;
  summary: string;
  source: string;
  url: string | null;
  symbols: string[];
  created_at: string;
  holding: boolean;
};

function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (!Number.isFinite(m)) return "";
  if (m < 60) return `${m}m ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
}

/** Live stock news: Dallin's holdings and the wider market, each with a short summary. */
export function NewsFeed({ slot = "100k" }: { slot?: AlpacaSlot }) {
  const [news, setNews] = useState<NewsItem[] | null>(null);
  const [filter, setFilter] = useState<"all" | "mine">("all");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(withAccountQuery("/api/trading/news", slot), { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { news?: NewsItem[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `News failed (${res.status})`);
      setNews(json.news ?? []);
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

  const shown = (news ?? []).filter((n) => filter === "all" || n.holding);

  return (
    <section className="glass hud p-4" aria-label="Stock news">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="label">Market news · live</span>
          <div className="flex gap-1">
            {(["all", "mine"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-sm border px-2 py-0.5 font-display text-[9px] tracking-[0.2em] transition",
                  filter === f ? "border-cyan/50 bg-cyan/15 text-cyan" : "border-edge text-ink-faint hover:text-ink",
                )}
              >
                {f === "all" ? "ALL" : "MY HOLDINGS"}
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => void load()} className="text-ink-faint hover:text-ink" aria-label="Refresh news">
          <RefreshCw className={cn("size-4", loading && "animate-spin")} />
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red">{error}</p>}
      {!news && !error && <p className="label mt-3 animate-pulse">Loading news…</p>}
      {news && shown.length === 0 && (
        <p className="mt-3 text-sm text-ink-faint">{filter === "mine" ? "No news on your holdings right now." : "No news yet today."}</p>
      )}
      <ul className="mt-3 max-h-[28rem] space-y-3 overflow-y-auto pr-1">
        {shown.map((n) => (
          <li key={n.id} className="border-t border-edge/60 pt-3 first:border-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {n.symbols.map((s) => (
                <span key={s} className="rounded-sm border border-cyan/40 px-1 font-mono text-[10px] text-cyan">
                  {s}
                </span>
              ))}
              {n.holding && <span className="label !text-[9px] !text-amber">HOLDING</span>}
              <span className="label !text-[9px]">
                {[n.source, ago(n.created_at)].filter(Boolean).join(" · ")}
              </span>
            </div>
            <h3 className="mt-1 text-sm font-medium text-ink">
              {n.url ? (
                <a href={n.url} target="_blank" rel="noopener noreferrer" className="hover:text-cyan">
                  {n.headline} <ExternalLink className="ml-0.5 inline size-3 text-ink-faint" />
                </a>
              ) : (
                n.headline
              )}
            </h3>
            {n.summary && <p className="mt-0.5 text-[13px] leading-snug text-ink-dim">{n.summary}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
