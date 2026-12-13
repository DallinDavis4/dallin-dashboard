"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usd } from "@/lib/trading-client";
import { cn } from "@/lib/utils";

type Bar = { t: string; c: number };
const PICKS = ["SPY", "QQQ", "AAPL", "NVDA", "TSLA"];

/** Live price graph (5-minute bars, refreshed every 15 seconds). Shown in the Trading section. */
export function MarketChart() {
  const [symbol, setSymbol] = useState("SPY");
  const [draft, setDraft] = useState("");
  const [bars, setBars] = useState<Bar[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let dead = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/trading/bars?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" });
        const j = (await res.json()) as { bars?: Bar[]; error?: string };
        if (dead) return;
        if (!res.ok) throw new Error(j.error ?? "Couldn't load prices");
        setBars(j.bars ?? []);
        setError(null);
      } catch (e) {
        if (!dead) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!dead) setReady(true);
      }
    };
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 15_000);
    return () => {
      dead = true;
      clearTimeout(first);
      clearInterval(t);
    };
  }, [symbol]);

  const first = bars[0]?.c;
  const last = bars.at(-1)?.c;
  const change = first && last ? last - first : 0;
  const up = change >= 0;
  const color = up ? "#3DDC84" : "#FF4D5E";
  const data = bars.map((b) => ({ t: new Date(b.t).getTime(), v: b.c }));

  return (
    <div className="glass hud p-4" aria-label="Market graph">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <span className="label">Market · {symbol}</span>
          {last !== undefined && <span className="font-mono text-lg tabular-nums text-ink">{usd(last)}</span>}
          {first && last ? (
            <span className={cn("font-mono text-sm tabular-nums", up ? "text-green" : "text-red")}>
              {up ? "+" : "−"}
              {((Math.abs(change) / first) * 100).toFixed(2)}%
            </span>
          ) : null}
        </div>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const s = draft.trim().toUpperCase();
            if (s) setSymbol(s);
            setDraft("");
          }}
        >
          {PICKS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setSymbol(p)}
              className={cn("rounded-sm px-1.5 py-1 font-display text-[9px] tracking-[0.15em]", p === symbol ? "bg-cyan/15 text-cyan" : "text-ink-faint hover:text-ink")}
            >
              {p}
            </button>
          ))}
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ticker"
            aria-label="Ticker to chart"
            autoCapitalize="characters"
            autoComplete="off"
            className="w-16 rounded-sm border border-edge bg-black/30 px-2 py-1 font-mono text-xs text-ink outline-none focus:border-cyan/70"
          />
        </form>
      </div>
      <div className="mt-3 h-48 w-full">
        {data.length < 2 ? (
          <div className="grid h-full place-items-center text-sm text-ink-faint">
            {error ? <span className="text-red">{error}</span> : ready ? "No recent prices for this ticker." : <span className="label animate-pulse">Loading prices…</span>}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="market-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="t" hide type="number" domain={["dataMin", "dataMax"]} />
              <YAxis hide domain={["dataMin", "dataMax"]} />
              <Tooltip
                contentStyle={{ background: "#0a0f1c", border: "1px solid #1c2740", fontSize: 12 }}
                labelFormatter={(t) => new Date(Number(t)).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
                formatter={(v) => [usd(Number(v)), "Price"]}
              />
              <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.5} fill="url(#market-fill)" isAnimationActive={false} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
