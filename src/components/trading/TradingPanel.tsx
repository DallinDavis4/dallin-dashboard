"use client";

import { ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AlpacaSlot } from "@/lib/alpaca-accounts";
import { fetchTrading, isOpen, onRefresh, previewOrder, stage, type OrderRow, type TradingState, usd } from "@/lib/trading-client";
import { cn } from "@/lib/utils";
import { AlpacaDesk } from "./AlpacaDesk";
import { NewsLeads } from "./NewsLeads";
import { HoldingDetail, HoldingsList, PortfolioHero } from "./PortfolioView";
import { RobbyFigure } from "./RobbyFigure";

/** Live Alpaca account, positions, and orders. Shown in the Alpaca tab. */
export function TradingPanel({ slot = "100k", aside = null }: { slot?: AlpacaSlot; aside?: ReactNode }) {
  const [data, setData] = useState<TradingState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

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
      {/* Desktop: Investing KPIs top-left, portfolio graph top-right, Positions and Paper Ideas underneath. */}
      <div className="grid gap-4 xl:grid-cols-2 xl:items-stretch">
        <div ref={topRef} className={cn("order-1 min-w-0 scroll-mt-4", book && !held ? "contents" : "space-y-2 xl:col-span-2")}>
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
          {book?.account.trading_blocked && <p className="text-sm text-red xl:col-span-2">Alpaca has blocked trading on this account.</p>}
          {book && error && <p className="text-sm text-red xl:col-span-2">{error}</p>}
        </div>

        {book ? (
          <div className="order-2 min-w-0 h-full">
            <HoldingsList
              positions={book.positions}
              selected={held?.symbol ?? null}
              onSelect={(symbol) => {
                setSelected(symbol);
                topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            />
          </div>
        ) : null}

        {aside ? (
          <aside aria-label="Paper ideas" className={cn("order-3 min-w-0 h-full", !book && "xl:col-span-2")}>
            {aside}
          </aside>
        ) : null}
      </div>

      <AlpacaDesk slot={slot} />

      <NewsLeads slot={slot} />

      {book ? <OrdersDrawer openOrders={openOrders} recentOrders={recentOrders.slice(0, 15)} mode={book.mode} slot={slot} /> : null}
    </section>
  );
}

function OrdersDrawer({
  openOrders,
  recentOrders,
  mode,
  slot,
}: {
  openOrders: OrderRow[];
  recentOrders: OrderRow[];
  mode: "paper" | "live";
  slot: AlpacaSlot;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="glass hud p-3 sm:p-4">
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-left"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown className={cn("size-4 shrink-0 text-cyan transition-transform", open ? "rotate-0" : "-rotate-90")} aria-hidden />
        <span className="label whitespace-nowrap">Orders</span>
        <span className="ml-auto font-mono text-[11px] text-ink-dim">
          {openOrders.length} open · {recentOrders.length} recent
        </span>
      </button>
      {open ? (
        <div id={panelId} className="mt-3 space-y-4">
          <OrderList title="Open" empty="No open orders." orders={openOrders} mode={mode} slot={slot} />
          <OrderList title="Recent" empty="No orders yet." orders={recentOrders} mode={mode} slot={slot} />
        </div>
      ) : null}
    </div>
  );
}

function OrderList({ title, empty, orders, mode, slot }: { title: string; empty: string; orders: OrderRow[]; mode: "paper" | "live"; slot: AlpacaSlot }) {
  return (
    <div>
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
          /* a failed preview here just does nothing */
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
