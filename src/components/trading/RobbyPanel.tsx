"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useId, useState } from "react";
import { robbyAccountForSlot, SLOT_LABEL, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { accountLabel, accountTradable, isAlpacaPaperAccount } from "@/lib/robby/accounts";
import { canApprove, isPastExpiry, orderEcho } from "@/lib/robby/decide";
import { tradeTicket } from "@/lib/robby/trade-ticket";
import { strategyLabel } from "@/lib/robby/defined-risk";
import { describeEquity } from "@/lib/robby/equity-stop";
import { callHeadline, usd } from "@/lib/robby/format";
import type { AccountSnapshot, OptionsStructure, PortfolioSnapshot, RobbyIdea, RobbyState, RobbyStatus } from "@/lib/robby/types";
import { cn } from "@/lib/utils";
import { RobbyChat } from "./RobbyChat";

const STATUS_TONE: Record<RobbyStatus, string> = {
  pending: "border-amber/50 text-amber",
  approved: "border-cyan/50 text-cyan",
  rejected: "border-edge text-ink-faint",
  executed: "border-green/40 text-green",
  failed: "border-red/50 text-red",
  expired: "border-edge text-ink-faint",
};

async function readError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error || res.statusText || "Request failed";
}

function optionsLine(options: OptionsStructure): string {
  if (options.legs && options.legs.length > 0) {
    const profit = options.max_profit_usd == null ? "unlimited" : usd(options.max_profit_usd);
    const breaks = (options.breakevens ?? []).map((n) => usd(n)).join(", ");
    return `${strategyLabel(options.structure, options.legs)} · max loss ${usd(options.max_loss_usd)} · max profit ${profit}${breaks ? ` · breakeven ${breaks}` : ""}`;
  }
  const name = options.structure === "long_call" ? "Long call" : "Long put";
  return `${name} · ${options.contracts} × ${usd(options.strike)} · exp ${options.expiration} · max loss ${usd(options.max_loss_usd)} · breakeven ${usd(options.breakeven)}`;
}

function SnapshotCard({ snapshot }: { snapshot: PortfolioSnapshot | null }) {
  if (!snapshot) {
    return (
      <div className="glass hud p-4">
        <div className="label">Portfolio</div>
        <p className="mt-2 text-sm text-ink-faint">No snapshot yet. Robby posts one through the API.</p>
      </div>
    );
  }
  const advice = snapshot.accounts.filter((account) => !isAlpacaPaperAccount(account.account));
  return (
    <div className="glass hud space-y-4 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="label">Portfolio · posted by Robby</div>
        <time className="font-mono text-[11px] text-ink-faint" dateTime={snapshot.as_of}>
          {new Date(snapshot.as_of).toLocaleString()}
        </time>
      </div>
      {advice.length === 0 ? (
        <p className="text-sm text-ink-faint">No MCP or Individual accounts in this snapshot.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {advice.map((account) => (
            <AccountBlock key={account.account} account={account} />
          ))}
        </div>
      )}
    </div>
  );
}

function AccountBlock({ account }: { account: AccountSnapshot }) {
  const cashPct = account.equity_usd > 0 ? account.cash_usd / account.equity_usd : 0;
  const drawdown =
    account.peak_equity_usd && account.peak_equity_usd > 0 ? (account.equity_usd - account.peak_equity_usd) / account.peak_equity_usd : null;
  const paused = drawdown != null && drawdown <= -0.2;
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-[11px] tracking-[0.16em] text-ink uppercase">{accountLabel(account.account)}</div>
        {!accountTradable(account.account) && <span className="text-[11px] text-violet">Advice only</span>}
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2">
        <div>
          <dt className="label !text-[9px]">Equity</dt>
          <dd className="font-mono text-sm text-ink">{usd(account.equity_usd)}</dd>
        </div>
        <div>
          <dt className="label !text-[9px]">Cash</dt>
          <dd className="font-mono text-sm text-ink">
            {usd(account.cash_usd)} <span className="text-ink-faint">({(cashPct * 100).toFixed(0)}%)</span>
          </dd>
        </div>
        <div>
          <dt className="label !text-[9px]">Vs peak</dt>
          <dd className={cn("font-mono text-sm", paused ? "text-amber" : "text-ink")}>{drawdown == null ? "—" : `${(drawdown * 100).toFixed(1)}%`}</dd>
        </div>
      </dl>
      {paused && <p className="mt-2 text-xs text-amber">20% below peak. Robby should pause new buys.</p>}
      {account.holdings.length === 0 ? (
        <p className="mt-2 text-sm text-ink-faint">No holdings in this snapshot.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {[...account.holdings]
            .sort((a, b) => b.market_value_usd - a.market_value_usd)
            .slice(0, 8)
            .map((holding) => (
              <li key={holding.ticker} className="flex justify-between gap-3 font-mono text-xs">
                <span className="text-ink">{holding.ticker}</span>
                <span className="text-ink-dim">
                  {usd(holding.market_value_usd)}
                  {holding.weight != null && <span className="text-ink-faint"> · {(holding.weight * 100).toFixed(0)}%</span>}
                </span>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function IdeaCard({
  idea,
  now,
  busy,
  onApprove,
  onReject,
}: {
  idea: RobbyIdea;
  now: Date;
  busy: boolean;
  onApprove: (idea: RobbyIdea) => void;
  onReject: (idea: RobbyIdea) => void;
}) {
  const rejectable = idea.status === "pending" && !isPastExpiry(idea, now);
  const advice = !isAlpacaPaperAccount(idea.account);
  const approvable = canApprove(idea, now);
  const orderLabel = idea.call === "buy" ? "BUY" : "SELL";
  const ticket = tradeTicket(idea);
  return (
    <article className="rounded-sm border border-edge/80 bg-black/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.16em] uppercase", STATUS_TONE[idea.status])}>
          {idea.status}
        </span>
        <span className="font-mono text-[11px] text-ink-dim">{accountLabel(idea.account)}</span>
        {isAlpacaPaperAccount(idea.account) && (
          <span className="rounded-sm border border-amber/50 px-1.5 py-0.5 font-display text-[9px] tracking-[0.16em] text-amber">PAPER</span>
        )}
        {idea.source === "auto" && (
          <span className="rounded-sm border border-cyan/50 px-1.5 py-0.5 font-display text-[9px] tracking-[0.16em] text-cyan">Robby auto (paper)</span>
        )}
        {advice && (
          <span className="text-[11px] text-violet">{idea.account === "individual" ? "Advice only, trade it yourself" : "Advice only"}</span>
        )}
      </div>
      <h3 className="mt-2 font-display text-sm tracking-[0.04em] text-ink">{callHeadline(idea)}</h3>
      {idea.order_type && (
        <p className="mt-1 font-mono text-xs text-ink-dim">
          {idea.equity_order ? describeEquity(idea.equity_order, idea.limit_price) : idea.order_type === "limit" ? `Limit ${idea.limit_price == null ? "" : usd(idea.limit_price)}` : idea.order_type === "market" ? "Market" : idea.order_type?.replaceAll("_", " ")}
          {idea.options ? ` · ${optionsLine(idea.options)}` : ""}
          {ticket?.instrument === "option" ? ` · ${ticket.symbol}` : ""}
          {ticket?.instrument === "crypto" ? " · GTC" : ""}
        </p>
      )}
      <p className="mt-2 text-sm text-ink">{idea.thesis}</p>
      {idea.risks && <p className="mt-1 text-sm text-ink-dim">Risks: {idea.risks}</p>}
      {idea.alpaca_status && (
        <p className="mt-2 font-mono text-xs text-ink-dim">
          Alpaca {idea.alpaca_status}
          {idea.alpaca_order_id ? ` · ${idea.alpaca_order_id.slice(0, 8)}` : ""}
        </p>
      )}
      {idea.status === "executed" && idea.fill_price != null && (
        <p className="mt-1 font-mono text-xs text-green">Filled at {usd(idea.fill_price)}</p>
      )}
      {idea.status === "failed" && idea.failure_reason && <p className="mt-1 text-sm text-red">{idea.failure_reason}</p>}
      {idea.status === "approved" && idea.alpaca_order_id && (
        <p className="mt-1 text-xs text-cyan">Order working at Alpaca.</p>
      )}
      {(approvable || rejectable) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {approvable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onApprove(idea)}
              className="rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2 font-display text-[10px] tracking-[0.18em] text-cyan hover:bg-cyan/20 disabled:opacity-40"
            >
              {orderLabel}
            </button>
          )}
          {rejectable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onReject(idea)}
              className="rounded-sm border border-edge px-3 py-2 font-display text-[10px] tracking-[0.18em] text-ink-dim hover:text-ink disabled:opacity-40"
            >
              REJECT
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function ConfirmDialog({
  idea,
  mode,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  idea: RobbyIdea;
  mode: "paper" | "live";
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const ticket = tradeTicket(idea);
  const live = mode === "live";
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] grid place-items-end bg-black/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:place-items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <motion.div initial={{ y: 16 }} animate={{ y: 0 }} exit={{ y: 16 }} className="rh-keep-dark glass hud w-full max-w-md space-y-4 !bg-[#070b16]/95 p-5">
        <div className="flex items-center justify-between gap-2">
          <div id={titleId} className="label">
            Confirm order
          </div>
          <span
            className={cn(
              "rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.2em]",
              live ? "border-red/60 text-red" : "border-amber/50 text-amber",
            )}
          >
            {live ? "LIVE" : "PAPER"}
          </span>
        </div>
        {ticket && (
          <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
            <dt className="text-ink-faint">{ticket.instrument === "option" ? "OCC" : "Ticker"}</dt>
            <dd className="text-right font-mono text-ink">{ticket.symbol}</dd>
            <dt className="text-ink-faint">Side</dt>
            <dd className="text-right font-mono text-ink uppercase">{ticket.side === "buy" ? (ticket.instrument === "option" ? "BUY TO OPEN" : "BUY") : ticket.instrument === "option" ? "SELL TO CLOSE" : "SELL"}</dd>
            <dt className="text-ink-faint">{ticket.contracts != null ? "Contracts" : ticket.qty != null ? "Qty" : "Notional"}</dt>
            <dd className="text-right font-mono text-ink">{ticket.contracts ?? ticket.qty ?? usd(ticket.notional ?? 0)}</dd>
            <dt className="text-ink-faint">Order</dt>
            <dd className="text-right font-mono text-ink">{ticket.type}{ticket.time_in_force === "gtc" ? " · GTC" : ""}</dd>
            <dt className="text-ink-faint">{ticket.instrument === "option" ? "Per-share limit" : "Limit"}</dt>
            <dd className="text-right font-mono text-ink">{ticket.limit_price == null ? "—" : usd(ticket.limit_price)}</dd>
            {ticket.premium_usd != null && (
              <>
                <dt className="text-ink-faint">{ticket.side === "buy" ? "Total premium" : "Credit"}</dt>
                <dd className="text-right font-mono text-ink">{usd(ticket.premium_usd)}{ticket.side === "buy" ? " max loss" : ""}</dd>
              </>
            )}
          </dl>
        )}
        <p className="text-sm text-ink">{idea.thesis}</p>
        <p className="text-xs text-ink-faint">
          {live ? "This is the live account. " : "Paper account. "}
          Nothing is sent until you tap confirm. Confirm places this order through Alpaca.
        </p>
        {error && (
          <p className="text-sm text-red" role="alert">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 rounded-sm border border-edge px-3 py-2.5 font-display text-[11px] tracking-[0.22em] text-ink-dim hover:text-ink disabled:opacity-40"
          >
            BACK
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || !ticket}
            autoFocus
            className="flex-1 rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2.5 font-display text-[11px] tracking-[0.22em] text-cyan hover:bg-cyan/20 disabled:opacity-40"
          >
            {busy ? "SENDING…" : "CONFIRM"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export function RobbyPanel({ lane, slot = "100k" }: { lane: "paper" | "advice"; slot?: AlpacaSlot }) {
  const [state, setState] = useState<RobbyState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const res = await fetch("/api/robby/state", { cache: "no-store" });
    if (!res.ok) throw new Error(await readError(res));
    setState((await res.json()) as RobbyState);
    setNow(new Date());
    setError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = () => {
      load().catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load Robby");
      });
    };
    const first = setTimeout(run, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, 20_000);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const confirming = confirmingId ? (state?.ideas.find((idea) => idea.id === confirmingId && idea.status === "pending") ?? null) : null;

  const reject = async (idea: RobbyIdea) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/robby/ideas/${idea.id}/reject`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      if (!res.ok) throw new Error(await readError(res));
      await load();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Could not reject");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!confirming) return;
    const echo = orderEcho(confirming);
    if (!echo) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const res = await fetch(`/api/robby/ideas/${confirming.id}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(echo),
      });
      if (!res.ok) throw new Error(await readError(res));
      setConfirmingId(null);
      await load();
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Could not approve");
      load().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const paperAccount = robbyAccountForSlot(slot);
  const ideas = (state?.ideas ?? []).filter((idea) => (lane === "paper" ? idea.account === paperAccount : !isAlpacaPaperAccount(idea.account)));
  const open = ideas.filter((idea) => idea.status === "pending" || idea.status === "approved");
  const earlier = ideas.filter((idea) => idea.status !== "pending" && idea.status !== "approved").slice(0, 8);

  return (
    <section className="space-y-4" aria-label="Robby">
      <div className="glass hud p-4">
        <div className="label">{lane === "paper" ? "Paper book" : "Robby"}</div>
        <p className="mt-2 text-sm text-ink-dim">
          {lane === "paper"
            ? `Stocks, crypto, and options for the Alpaca ${SLOT_LABEL[slot]} paper account. Ask Robby about this book here. Nothing is sent until you tap confirm.`
            : "Advice for the MCP and Individual accounts. These ideas are not sent to Alpaca. Paper orders are confirmed on the Alpaca tab."}
        </p>
      </div>
      {error && <p className="text-sm text-red">{error}</p>}
      {banner && (
        <p className="text-sm text-amber" role="status">
          {banner}
        </p>
      )}
      {confirmingId && state && !confirming && (
        <p className="text-sm text-amber" role="status">
          That idea is no longer open. Review the list before approving.
        </p>
      )}
      <div className={cn("grid gap-4", lane === "advice" && "lg:grid-cols-[minmax(0,1fr)_minmax(280px,400px)]")}>
        {lane === "paper" && (
          <div className="glass hud p-4">
            <div className="label mb-3">Ask Robby</div>
            <RobbyChat
              desk="alpaca"
              slot={slot}
              onProposed={() => {
                load().catch(() => {});
              }}
            />
          </div>
        )}
        <div className={cn("space-y-4", lane === "advice" && "order-2 lg:order-1")}>
          {lane === "advice" &&
            (state == null ? (
              <div className="glass hud p-4">
                <span className="label animate-pulse">Loading ideas…</span>
              </div>
            ) : (
              <SnapshotCard snapshot={state.snapshot} />
            ))}
          <div className="glass hud space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="label">{lane === "paper" ? "Paper ideas" : "Advice"}</div>
              {lane === "paper" && (
                <span className="rounded-sm border border-amber/50 px-1.5 py-0.5 font-display text-[9px] tracking-[0.16em] text-amber">PAPER</span>
              )}
            </div>
            {lane === "paper" && state?.weekly && (
              <div className="rounded-sm border border-violet/40 bg-violet/10 p-3">
                <div className="label !text-violet">Winnings and learnings</div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{state.weekly.body}</p>
              </div>
            )}
            {open.length === 0 && (
              <p className="text-sm text-ink-faint">{lane === "paper" ? `No ideas on the ${SLOT_LABEL[slot]} account.` : "No advice."}</p>
            )}
            {open.map((idea) => (
              <IdeaCard
                key={idea.id}
                idea={idea}
                now={now}
                busy={busy}
                onApprove={(next) => {
                  setConfirmError(null);
                  setBanner(null);
                  setConfirmingId(next.id);
                }}
                onReject={(next) => void reject(next)}
              />
            ))}
            {earlier.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="label">Earlier</div>
                {earlier.map((idea) => (
                  <IdeaCard key={idea.id} idea={idea} now={now} busy={busy} onApprove={() => {}} onReject={() => {}} />
                ))}
              </div>
            )}
          </div>
        </div>
        {lane === "advice" && (
          <div className="glass hud p-4 order-1 lg:order-2">
            <div className="label mb-3">Ask Robby</div>
            <RobbyChat
              desk="advice"
              onProposed={() => {
                load().catch(() => {});
              }}
            />
          </div>
        )}
      </div>
      <AnimatePresence>
        {confirming && (
          <ConfirmDialog
            key={confirming.id}
            idea={confirming}
            mode={slot === "100k" ? (state?.trading.mode ?? "paper") : "paper"}
            busy={busy}
            error={confirmError}
            onClose={() => {
              if (!busy) setConfirmingId(null);
            }}
            onConfirm={() => void confirm()}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
