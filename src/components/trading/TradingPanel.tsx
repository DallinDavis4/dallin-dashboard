"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AlpacaSlot } from "@/lib/alpaca-accounts";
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
import { getPaperIdeasOpen, getPaperIdeasOpenServer, subscribePaperIdeasOpen } from "./paperIdeasOpen";
import { HoldingDetail, HoldingsList, PortfolioHero, PortfolioMascot, signed, tone } from "./PortfolioView";
import { RobbyFigure } from "./RobbyFigure";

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


/** Live Alpaca account, positions, orders and an order ticket. Shown in the Alpaca tab. */
export function TradingPanel({ slot = "100k", aside = null }: { slot?: AlpacaSlot; aside?: ReactNode }) {
  const [data, setData] = useState<TradingState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const ideasOpen = useSyncExternalStore(subscribePaperIdeasOpen, getPaperIdeasOpen, getPaperIdeasOpenServer);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchTrading(slot));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [slot]);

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

  const book = data?.connected ? data : null;
  const openOrders = book ? book.orders.filter(isOpen) : [];
  const recentOrders = book ? book.orders.filter((o) => !isOpen(o)) : [];
  const held = book?.positions.find((p) => p.symbol === selected) ?? null;

  return (
    <section className="space-y-4" aria-label="Trading">
      {/* Below xl the blocks stack: chart and positions, then Ask Robby and Paper Ideas, then the rest.
          From xl up they form two columns: the book on the left, Ask Robby and Paper Ideas on the right.
          Collapsed Paper Ideas drop to a slim bar so the chart and positions can use the full width.
          Ask Robby stays under the chart when that happens. */}
      <div
        className={cn(
          "grid gap-4 xl:items-start",
          aside && ideasOpen && "xl:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]",
        )}
      >
        <div className={cn("contents", ideasOpen && "xl:flex xl:min-w-0 xl:flex-col xl:gap-4")}>
          <div
            className={cn(
              "order-1 grid min-w-0 items-start gap-4 xl:order-none",
              // Side-by-side only once the chart still has room for the account value and range tabs.
              book && "min-[1400px]:grid-cols-[minmax(420px,1fr)_minmax(280px,340px)]",
            )}
          >
            <div ref={topRef} className={cn("min-w-0 scroll-mt-4", book && !held ? "contents" : "space-y-2")}>
              {!data ? (
                <div className="glass hud space-y-3 p-4 text-sm text-ink-faint">
                  <RobbyFigure dayPl={null} status="Linking" compact />
                  {error ? <span className="text-red">{error}</span> : <span className="label animate-pulse">Linking to Alpaca…</span>}
                </div>
              ) : !book ? (
                <div className="glass hud space-y-2 p-4">
                  <RobbyFigure dayPl={null} status="Waiting on Alpaca" compact />
                  <div className="label">Alpaca · not connected</div>
                  <p className="text-sm text-ink-dim">{data.message ?? "This Alpaca paper account is not connected."}</p>
                </div>
              ) : held ? (
                <HoldingDetail
                  position={held}
                  equity={book.account.equity}
                  onBack={() => setSelected(null)}
                  slot={slot}
                  actions={held.side === "long" ? <SellButton symbol={held.symbol} qty={held.qty} slot={slot} /> : undefined}
                />
              ) : (
                <PortfolioHero
                  account={book.account}
                  positions={book.positions}
                  mode={book.mode}
                  marketOpen={book.clock.is_open}
                  loading={loading}
                  slot={slot}
                  onRefresh={() => void load()}
                />
              )}
              {book?.account.trading_blocked && <p className="text-sm text-red">Alpaca has blocked trading on this account.</p>}
              {book && error && <p className="text-sm text-red">{error}</p>}
            </div>

            {book && (
              <div className="order-2 sm:order-3 min-[1400px]:col-start-2 min-[1400px]:row-span-2 min-[1400px]:row-start-1">
                <HoldingsList
                  positions={book.positions}
                  selected={held?.symbol ?? null}
                  onSelect={(symbol) => {
                    setSelected(symbol);
                    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                />
              </div>
            )}
            {book && !held && (
              <div className="order-4 min-[1400px]:col-span-2">
                <PortfolioMascot account={book.account} positions={book.positions} />
              </div>
            )}
          </div>

          {book && (
            <div className={cn("order-3 min-w-0 space-y-4", ideasOpen && "xl:order-none")}>
              <OrderTicket maxUsd={book.max_order_usd} slot={slot} />
              <StrategyList positions={book.positions} />
              <OrderList title="Open orders" empty="No open orders." orders={openOrders} mode={book.mode} slot={slot} />
              <OrderList title="Recent orders" empty="No orders yet." orders={recentOrders.slice(0, 15)} mode={book.mode} slot={slot} />
              <MarketChart slot={slot} />
            </div>
          )}
        </div>

        {aside ? (
          <aside aria-label="Paper ideas" className={cn("order-2 min-w-0", ideasOpen && "xl:order-none")}>
            {aside}
          </aside>
        ) : null}
      </div>

      {book && <NewsFeed slot={slot} />}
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

function OrderList({ title, empty, orders, mode, slot }: { title: string; empty: string; orders: OrderRow[]; mode: "paper" | "live"; slot: AlpacaSlot }) {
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
                    onClick={() => stage({ kind: "cancel", order: o, mode, slot })}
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
function SellButton({ symbol, qty, slot }: { symbol: string; qty: number; slot: AlpacaSlot }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          stage({ kind: "order", preview: await previewOrder({ symbol, side: "sell", qty, type: "market" }, slot), slot });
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

function OrderTicket({ maxUsd, slot }: { maxUsd: number; slot: AlpacaSlot }) {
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
      stage({ kind: "order", preview: await previewOrder(order, slot), slot });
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
