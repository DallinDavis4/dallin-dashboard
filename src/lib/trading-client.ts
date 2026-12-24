"use client";

import { withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";

/**
 * Browser side of trading. Orders are only *staged* here; nothing reaches Alpaca until Dallin taps
 * Confirm in OrderConfirm. Jarvis's tools call stage*, never send*.
 */

export type { AlpacaSlot };

export type OrderInput = {
  symbol: string;
  side: "buy" | "sell";
  qty?: number;
  notional?: number;
  type: "market" | "limit";
  limit_price?: number;
};
export type Preview = OrderInput & { mode: "paper" | "live"; price: number | null; estimated_usd: number; market_open: boolean };
export type OrderRow = {
  id: string;
  symbol: string;
  side: string;
  type: string;
  qty: number | null;
  notional: number | null;
  limit_price: number | null;
  stop_price?: number | null;
  trail_price?: number | null;
  trail_percent?: number | null;
  order_class?: string | null;
  parent_order_id?: string | null;
  filled_qty: number;
  filled_avg_price: number | null;
  status: string;
  submitted_at: string;
  legs?: OrderRow[];
};
export type PositionRow = {
  symbol: string;
  qty: number;
  side: string;
  avg_entry_price: number;
  current_price: number;
  market_value: number;
  unrealized_pl: number;
  unrealized_plpc: number;
  day_pl: number;
  asset_class?: string | null;
  name?: string | null;
};
export type TradingState =
  | { connected: false; mode: "paper" | "live"; max_order_usd: number; paper_account?: AlpacaSlot; message?: string }
  | {
      connected: true;
      mode: "paper" | "live";
      max_order_usd: number;
      paper_account?: AlpacaSlot;
      message?: string;
      account: { equity: number; day_pl: number; day_pl_pct: number; cash: number; buying_power: number; trading_blocked: boolean };
      positions: PositionRow[];
      orders: OrderRow[];
      clock: { is_open: boolean; next_open: string; next_close: string };
    };

export type OptionOrderInput = { asset: "option"; symbol: string; side: "buy"; qty: number; limit_price: number };
export type OptionPreview = OptionOrderInput & { mode: "paper" | "live"; price: number | null; estimated_usd: number; market_open: boolean };

export type Staged =
  | { kind: "order"; preview: Preview; slot?: AlpacaSlot }
  | { kind: "option"; preview: OptionPreview; label: string; slot?: AlpacaSlot }
  | { kind: "cancel"; order: OrderRow; mode: "paper" | "live"; slot?: AlpacaSlot };

function bodyWithAccount<T extends object>(body: T, slot: AlpacaSlot): T | (T & { account: AlpacaSlot }) {
  if (slot === "100k") return body;
  return { ...body, account: slot };
}

const OPEN = new Set(["new", "accepted", "pending_new", "partially_filled", "held", "accepted_for_bidding", "pending_replace"]);
export const isOpen = (o: OrderRow) => OPEN.has(o.status);

export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export function describe(o: OrderInput): string {
  const amount = o.notional !== undefined ? `${usd(o.notional)} of ${o.symbol}` : `${o.qty} ${o.qty === 1 ? "share" : "shares"} of ${o.symbol}`;
  return `${o.side === "buy" ? "Buy" : "Sell"} ${amount}${o.type === "limit" && o.limit_price ? ` at ${usd(o.limit_price)} or better` : " at market"}`;
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}

export async function fetchTrading(slot: AlpacaSlot = "100k"): Promise<TradingState> {
  return json<TradingState>(await fetch(withAccountQuery("/api/trading", slot), { cache: "no-store" }));
}

export async function previewOrder(o: OrderInput, slot: AlpacaSlot = "100k"): Promise<Preview> {
  const r = await json<{ preview: Preview }>(
    await fetch("/api/trading/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyWithAccount(o, slot)) }),
  );
  return r.preview;
}

export async function previewOption(o: OptionOrderInput, slot: AlpacaSlot = "100k"): Promise<OptionPreview> {
  const r = await json<{ preview: OptionPreview }>(
    await fetch("/api/trading/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyWithAccount(o, slot)) }),
  );
  return r.preview;
}

/** Only OrderConfirm calls these. */
export async function sendOption(o: OptionOrderInput, slot: AlpacaSlot = "100k"): Promise<OrderRow> {
  const r = await json<{ order: OrderRow }>(
    await fetch("/api/trading/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyWithAccount(o, slot)) }),
  );
  return r.order;
}
export async function sendOrder(o: OrderInput, slot: AlpacaSlot = "100k"): Promise<OrderRow> {
  const r = await json<{ order: OrderRow }>(
    await fetch("/api/trading/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyWithAccount(o, slot)) }),
  );
  return r.order;
}
export async function sendCancel(id: string, slot: AlpacaSlot = "100k"): Promise<void> {
  await json(
    await fetch("/api/trading/order", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyWithAccount({ id }, slot)),
    }),
  );
}

// A tiny event bus between the trading UI, the confirm sheet and Jarvis.
const STAGE = "trading:stage";
const RESULT = "trading:result";
const REFRESH = "trading:refresh";

export function stage(s: Staged) {
  window.dispatchEvent(new CustomEvent<Staged>(STAGE, { detail: s }));
}
export function onStage(fn: (s: Staged) => void) {
  const h = (e: Event) => fn((e as CustomEvent<Staged>).detail);
  window.addEventListener(STAGE, h);
  return () => window.removeEventListener(STAGE, h);
}
/** What happened after a staged order or cancel: told to Jarvis if he's listening. */
export function announce(text: string) {
  window.dispatchEvent(new CustomEvent<string>(RESULT, { detail: text }));
  window.dispatchEvent(new Event(REFRESH));
}
export function onAnnounce(fn: (text: string) => void) {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(RESULT, h);
  return () => window.removeEventListener(RESULT, h);
}
export function onRefresh(fn: () => void) {
  window.addEventListener(REFRESH, fn);
  return () => window.removeEventListener(REFRESH, fn);
}
