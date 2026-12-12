import "server-only";
import type { Account, Position, TradingMode } from "@/lib/alpaca";
import { getStore } from "@/lib/store";

/**
 * Keeps the Trading section's three cards in step with Alpaca, so they (and Jarvis's
 * get_dashboard) show real numbers. Writes only when a number changed, at most once a minute.
 */
let last = { print: "", at: 0 };

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export async function syncTradingCards(mode: TradingMode, account: Account, positions: Position[]) {
  const print = JSON.stringify([mode, account.equity.toFixed(2), account.day_pl.toFixed(2), positions.map((p) => [p.symbol, p.qty])]);
  if (print === last.print || Date.now() - last.at < 60_000) return;
  last = { print, at: Date.now() };

  const tag = mode === "paper" ? "Paper account" : "LIVE account";
  const store = getStore();
  await Promise.all([
    store.upsertCard(
      {
        key: "trading-balance",
        title: "Account balance",
        section: "Trading",
        status: account.trading_blocked ? "alert" : "ok",
        body: `${tag}. Buying power ${usd(account.buying_power)}, cash ${usd(account.cash)}.`,
        data: { value: Math.round(account.equity * 100) / 100, unit: "USD" },
      },
      "alpaca",
    ),
    store.upsertCard(
      {
        key: "trading-pnl",
        title: "P&L today",
        section: "Trading",
        status: account.day_pl < 0 ? "attention" : "ok",
        body: `${tag}. ${(account.day_pl_pct * 100).toFixed(2)}% since yesterday's close.`,
        data: { value: Math.round(account.day_pl * 100) / 100, unit: "USD today" },
      },
      "alpaca",
    ),
    store.upsertCard(
      {
        key: "trading-positions",
        title: "Open positions",
        section: "Trading",
        status: positions.length ? "active" : "idle",
        body: `${tag}.`,
        data: {
          value: positions.length,
          unit: "open",
          items: positions.length
            ? positions.slice(0, 12).map((p) => `${p.symbol} ${p.qty} @ ${usd(p.current_price)} (${p.unrealized_pl >= 0 ? "+" : ""}${usd(p.unrealized_pl)})`)
            : ["No open positions"],
        },
      },
      "alpaca",
    ),
  ]);
}
