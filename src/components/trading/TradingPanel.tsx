"use client";

import { RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  fetchTrading,
  isOpen,
  onRefresh,
  type OrderInput,
  type OrderRow,
  previewOrder,
  stage,
  type TradingState,
  usd,
} from "@/lib/trading-client";
import { groupStrategies } from "@/lib/robby/defined-risk";
import { cn } from "@/lib/utils";
import { MarketChart } from "./MarketChart";
import { NewsFeed } from "./NewsFeed";

const field =
  "w-full rounded-sm border border-edge bg-black/30 px-3 py-2 font-mono text-sm text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40";

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="grid grid-flow-col rounded-sm border border-edge p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            "rounded-[2px] px-2 py-1.5 font-display text-[10px] tracking-[0.2em] transition",
            value === v ? "bg-cyan/15 text-cyan" : "text-ink-faint hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
const tone = (n: number) => (n > 0 ? "text-green" : n < 0 ? "text-red" : "text-ink-dim");

/** Live Alpaca account, positions, orders and an order ticket. Shown in the Trading section. */
export function TradingPanel() {
  const [data, setData] = useState<TradingState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchTrading());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 15_000);
    const off = onRefresh(() => setTimeout(() => void load(), 1200));
    return () => {
      clearTimeout(first);
      clearInterval(t);
      off();
    };
  }, [load]);

  if (!data) {
    return (
      <section className="glass hud p-4 text-sm text-ink-faint" aria-label="Trading">
        {error ? <span className="text-red">{error}</span> : <span className="label animate-pulse">Linking to Alpaca…</span>}
      </section>
    );
  }

  if (!data.connected) {
    return (
      <section className="glass hud space-y-2 p-4" aria-label="Trading">
        <div className="label">Alpaca · not connected</div>
        <p className="text-sm text-ink-dim">
          Add <code className="font-mono text-ink">ALPACA_API_KEY_ID</code> and <code className="font-mono text-ink">ALPACA_API_SECRET_KEY</code>{" "}
          (paper keys) in Vercel, then redeploy.
        </p>
      </section>
    );
  }

  const { account, positions, orders, clock, mode } = data;
  const openOrders = orders.filter(isOpen);
  const recentOrders = orders.filter((o) => !isOpen(o));
  const invested = positions.reduce((n, p) => n + p.market_value, 0);
  const unrealized = positions.reduce((n, p) => n + p.unrealized_pl, 0);
  return (
    <section className="space-y-4" aria-label="Trading">
      <div className="glass hud p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="label">Alpaca</span>
            <span
              className={cn(
                "rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.2em]",
                mode === "live" ? "border-red/60 text-red" : "border-amber/50 text-amber",
              )}
            >
              {mode === "live" ? "LIVE" : "PAPER"}
            </span>
            <span className={cn("label !text-[9px]", clock.is_open ? "!text-green" : "")}>
              {clock.is_open ? "Market open" : "Market closed"}
            </span>
          </div>
          <button type="button" onClick={() => void load()} className="text-ink-faint hover:text-ink" aria-label="Refresh trading data">
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
          </button>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Equity", usd(account.equity), "text-ink"],
            ["Today", `${signed(account.day_pl)} (${(account.day_pl_pct * 100).toFixed(2)}%)`, tone(account.day_pl)],
            ["Buying power", usd(account.buying_power), "text-ink"],
            ["Cash", usd(account.cash), "text-ink"],
            ["Invested", usd(invested), "text-ink"],
            ["Open P&L", signed(unrealized), tone(unrealized)],
          ].map(([k, v, c]) => (
            <div key={k}>
              <dt className="label !text-[9px]">{k}</dt>
              <dd className={cn("mt-1 font-mono text-lg tabular-nums", c)}>{v}</dd>
            </div>
          ))}
        </dl>
        {account.trading_blocked && <p className="mt-2 text-sm text-red">Alpaca has blocked trading on this account.</p>}
        {error && <p className="mt-2 text-sm text-red">{error}</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <MarketChart />
          <StrategyList positions={positions} />
          <div className="glass hud p-4">
            <div className="label mb-2">Positions</div>
            <p className="mb-2 text-xs text-ink-faint">Every contract. Spreads are grouped above.</p>
            {positions.length === 0 ? (
              <p className="text-sm text-ink-faint">No open positions.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="label !text-[9px] text-left">
                      <th className="pb-1 font-normal">Symbol</th>
                      <th className="pb-1 pl-3 text-right font-normal">Qty</th>
                      <th className="hidden pb-1 pl-3 text-right font-normal sm:table-cell">Price</th>
                      <th className="pb-1 pl-3 text-right font-normal">Value</th>
                      <th className="pb-1 pl-3 text-right font-normal">P&amp;L</th>
                      <th className="pb-1 pl-2 font-normal"><span className="sr-only">Sell</span></th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {positions.map((p) => (
                      <tr key={p.symbol} className="border-t border-edge/60">
                        <td className="py-1.5 text-ink">{p.symbol}</td>
                        <td className="py-1.5 pl-3 text-right text-ink-dim">{p.qty}</td>
                        <td className="hidden py-1.5 pl-3 text-right text-ink-dim sm:table-cell">{usd(p.current_price)}</td>
                        <td className="py-1.5 pl-3 text-right text-ink">{usd(p.market_value)}</td>
                        <td className={cn("py-1.5 pl-3 text-right", tone(p.unrealized_pl))}>
                          {signed(p.unrealized_pl)} <span className="block text-[11px] sm:inline">({(p.unrealized_plpc * 100).toFixed(1)}%)</span>
                        </td>
                        <td className="py-1.5 pl-2 text-right">
                          {p.side === "long" && <SellButton symbol={p.symbol} qty={p.qty} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <OrderList title="Open orders" empty="No open orders." orders={openOrders} mode={mode} />
          <OrderList title="Recent orders" empty="No orders yet." orders={recentOrders.slice(0, 15)} mode={mode} />
        </div>

        <OrderTicket maxUsd={data.max_order_usd} />
      </div>

      <NewsFeed />
    </section>
  );
}

function StrategyList({ positions }: { positions: { symbol: string; qty: number; side: string; avg_entry_price: number; current_price: number; market_value: number; unrealized_pl: number }[] }) {
  const groups = groupStrategies(positions);
  if (groups.length === 0) return null;
  return (
    <div className="glass hud p-4">
      <div className="label mb-2">Strategies</div>
      <ul className="space-y-3">
        {groups.map((group) => (
          <li key={group.id} className="border-t border-edge/60 pt-3 first:border-0 first:pt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-display text-[11px] tracking-[0.14em] text-cyan uppercase">{group.label}</span>
              <span className={cn("font-mono text-sm tabular-nums", tone(group.unrealized_pl_usd))}>{signed(group.unrealized_pl_usd)}</span>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Net cost", usd(group.net_cost_usd)],
                ["Value", usd(group.market_value_usd)],
                ["Max loss", group.max_loss_usd == null ? "—" : usd(group.max_loss_usd)],
                ["Max profit", group.max_profit_usd == null ? "Unlimited" : usd(group.max_profit_usd)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="label !text-[9px]">{k}</dt>
                  <dd className="mt-0.5 font-mono text-sm tabular-nums text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-2 space-y-0.5 text-xs text-ink-dim">
              {group.legs.map((leg) => (
                <li key={`${group.id}-${leg.symbol}`} className="font-mono">
                  {leg.side} {leg.qty} {leg.symbol}
                  {leg.right === "stock" ? " shares" : ""}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OrderList({ title, empty, orders, mode }: { title: string; empty: string; orders: OrderRow[]; mode: "paper" | "live" }) {
  return (
    <div className="glass hud p-4">
      <div className="label mb-2">{title}</div>
      {orders.length === 0 ? (
        <p className="text-sm text-ink-faint">{empty}</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {orders.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 border-t border-edge/60 pt-1.5 first:border-0 first:pt-0">
              <span className="min-w-0 truncate">
                <span className={o.side === "buy" ? "text-green" : "text-red"}>{o.side.toUpperCase()}</span>{" "}
                <span className="font-mono text-ink">
                  {o.type && o.type !== "market" ? `${o.type.replaceAll("_", " ")} ` : ""}
                  {o.qty ?? (o.notional ? usd(o.notional) : "")} {o.symbol}
                </span>
                {o.limit_price != null ? <span className="text-ink-faint"> @ {usd(o.limit_price)}</span> : null}
                {o.stop_price != null ? <span className="text-ink-faint"> stop {usd(o.stop_price)}</span> : null}
                {o.trail_price != null ? <span className="text-ink-faint"> trail {usd(o.trail_price)}</span> : null}
                {o.trail_percent != null ? <span className="text-ink-faint"> trail {o.trail_percent}%</span> : null}
                {o.parent_order_id ? <span className="text-ink-faint"> child</span> : null}
                {o.filled_avg_price ? <span className="text-ink-faint"> · filled {o.filled_qty} @ {usd(o.filled_avg_price)}</span> : null}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className={cn("label !text-[9px]", o.status === "filled" && "!text-green", isOpen(o) && "!text-amber")}>
                  {o.status.replace(/_/g, " ")}
                </span>
                {isOpen(o) && (
                  <button
                    type="button"
                    onClick={() => stage({ kind: "cancel", order: o, mode })}
                    className="text-ink-faint hover:text-red"
                    aria-label={`Cancel ${o.side} order for ${o.symbol}`}
                  >
                    <X className="size-4" />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Stages a market sell of the whole position; still needs the Confirm tap. */
function SellButton({ symbol, qty }: { symbol: string; qty: number }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          stage({ kind: "order", preview: await previewOrder({ symbol, side: "sell", qty, type: "market" }) });
        } catch {
          /* the ticket shows errors; a failed preview here just does nothing */
        } finally {
          setBusy(false);
        }
      }}
      className="rounded-sm border border-red/40 px-1.5 py-0.5 font-display text-[9px] tracking-[0.2em] text-red hover:bg-red/10 disabled:opacity-50"
      aria-label={`Sell all ${symbol}`}
    >
      SELL
    </button>
  );
}

function OrderTicket({ maxUsd }: { maxUsd: number }) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [unit, setUnit] = useState<"shares" | "dollars">("shares");
  const [type, setType] = useState<"market" | "limit">("market");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); // keep what was typed: a refused order shouldn't wipe the ticket
    const form = new FormData(e.currentTarget);
    setError(null);
    const amount = Number(form.get("amount"));
    const order: OrderInput = {
      symbol: String(form.get("symbol") ?? "").trim().toUpperCase(),
      side,
      type: unit === "dollars" ? "market" : type,
      ...(unit === "dollars" ? { notional: amount } : { qty: amount }),
      ...(unit === "shares" && type === "limit" ? { limit_price: Number(form.get("limit")) } : {}),
    };
    setBusy(true);
    try {
      stage({ kind: "order", preview: await previewOrder(order) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="glass hud h-fit space-y-3 p-4" aria-label="Order ticket">
      <div className="label">Order ticket</div>
      <Seg value={side} onChange={setSide} options={[["buy", "BUY"], ["sell", "SELL"]]} />
      <input name="symbol" required placeholder="Ticker, e.g. AAPL" autoCapitalize="characters" autoComplete="off" className={field} />
      <Seg value={unit} onChange={setUnit} options={[["shares", "SHARES"], ["dollars", "DOLLARS"]]} />
      <input name="amount" required type="number" inputMode="decimal" min="0" step="any" placeholder={unit === "shares" ? "Shares" : "Dollars"} className={field} />
      {unit === "shares" && <Seg value={type} onChange={setType} options={[["market", "MARKET"], ["limit", "LIMIT"]]} />}
      {unit === "shares" && type === "limit" && (
        <input name="limit" required type="number" inputMode="decimal" min="0" step="any" placeholder="Limit price" className={field} />
      )}
      {error && <p className="text-sm text-red">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2.5 font-display text-[11px] tracking-[0.25em] text-cyan transition hover:bg-cyan/20 disabled:opacity-50"
      >
        {busy ? "CHECKING…" : "REVIEW ORDER"}
      </button>
      <p className="text-[11px] text-ink-faint">Day orders, US stocks and ETFs. Up to {usd(maxUsd)} per order. Nothing is sent until you confirm.</p>
    </form>
  );
}
