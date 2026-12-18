"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { cn } from "@/lib/utils";

type Bar = { t: string; c: number };

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Live five minute price graph for one ticker (SPY by default), refreshed every fifteen seconds. */
export function MarketChart({ slot = "100k" }: { slot?: AlpacaSlot }) {
  const [symbol, setSymbol] = useState("SPY");
  const [draft, setDraft] = useState("SPY");
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(withAccountQuery(`/api/trading/bars?symbol=${encodeURIComponent(symbol)}`, slot), { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { bars?: Bar[]; connected?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error ?? `Prices failed (${res.status})`);
      setBars(json.bars ?? []);
      setConnected(json.connected !== false);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [symbol, slot]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const s = draft.trim().toUpperCase();
    if (/^[A-Z.]{1,6}$/.test(s) && s !== symbol) {
      setBars(null);
      setSymbol(s);
    }
  }

  const first = bars?.[0]?.c;
  const last = bars?.[bars.length - 1]?.c;
  const change = first && last ? ((last - first) / first) * 100 : null;
  const color = change !== null && change < 0 ? "#D93A00" : "#00A804";

  return (
    <section className="glass hud p-4" aria-label="Market graph">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="label">Market · 5 min · live</span>
          <form onSubmit={submit} className="flex gap-1">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value.toUpperCase())}
              maxLength={6}
              aria-label="Ticker"
              className="w-20 rounded-sm border border-edge bg-transparent px-2 py-0.5 font-mono text-xs text-ink outline-none focus:border-cyan/60"
            />
            <button type="submit" className="rounded-sm border border-edge px-2 py-0.5 font-display text-[9px] tracking-[0.2em] text-ink-faint hover:text-ink">
              GO
            </button>
          </form>
        </div>
        <div className="flex items-center gap-3">
          {last !== undefined && (
            <span className="font-mono text-sm text-ink">
              {symbol} {last.toFixed(2)}
              {change !== null && (
                <span className={cn("ml-2 text-xs", change < 0 ? "text-red" : "text-green")}>
                  {change >= 0 ? "+" : ""}
                  {change.toFixed(2)}%
                </span>
              )}
            </span>
          )}
          <button type="button" onClick={() => void load()} className="text-ink-faint hover:text-ink" aria-label="Refresh graph">
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </button>
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-red">{error}</p>}
      {!bars && !error && <p className="label mt-3 animate-pulse">Loading prices…</p>}
      {bars && !connected && <p className="mt-3 text-sm text-ink-faint">Alpaca is not connected.</p>}
      {bars && connected && bars.length < 2 && <p className="mt-3 text-sm text-ink-faint">No recent prices for {symbol}.</p>}
      {bars && bars.length >= 2 && (
        <div className="mt-3 h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={bars} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="market-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="t" tickFormatter={time} tick={{ fill: "#707b86", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={48} />
              <YAxis orientation="right" domain={["dataMin", "dataMax"]} tick={{ fill: "#707b86", fontSize: 10 }} axisLine={false} tickLine={false} width={48} tickFormatter={(v: number) => v.toFixed(2)} />
              <Tooltip
                contentStyle={{ background: "#ffffff", color: "#1a1d21", border: "1px solid #e3e8ec", fontSize: 12 }}
                labelFormatter={(v) => time(String(v))}
                formatter={(v) => [Number(v).toFixed(2), symbol]}
              />
              <Area type="monotone" dataKey="c" stroke={color} strokeWidth={1.5} fill="url(#market-fill)" isAnimationActive={false} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
