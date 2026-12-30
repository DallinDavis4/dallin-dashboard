"use client";

import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import { robbyAccountForSlot, SLOT_LABEL, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { defaultPositionTab, positionTab, type PositionTab } from "@/lib/portfolio";
import { accountLabel, isAlpacaPaperAccount } from "@/lib/robby/accounts";
import { notesForTab, weeklyForTab } from "@/lib/robby/message-target";
import { canApprove, isPastExpiry, orderEcho } from "@/lib/robby/decide";
import {
  actionedBy,
  actionWord,
  groupPaperIdeas,
  ideaTimestamp,
  localStamp,
  optionHeadline,
  paperIdeaCounts,
  paperIdeaCountSummary,
  priceLine,
  relativeTime,
  sizeLine,
  statusBadge,
} from "@/lib/robby/idea-display";
import { tradeTicket } from "@/lib/robby/trade-ticket";
import { snapshotFreshness, usd } from "@/lib/robby/format";
import type { ChatLine, RobbyIdea, RobbyState } from "@/lib/robby/types";
import { cn } from "@/lib/utils";
import { AllocationRing } from "./AllocationRing";
import { PositionTabs } from "./PositionTabs";
import { getPaperIdeasOpen, getPaperIdeasOpenServer, setPaperIdeasOpen, subscribePaperIdeasOpen } from "./paperIdeasOpen";
import { Odometer } from "./Odometer";
import { RobbyFigure } from "./RobbyFigure";

const BADGE_TONE: Record<string, string> = {
  Idea: "border-amber/50 bg-amber/10 text-amber",
  Working: "border-cyan/50 bg-cyan/10 text-cyan",
  Filled: "border-green/40 bg-green/10 text-green",
  Rejected: "border-edge text-ink-faint",
  Failed: "border-red/50 bg-red/10 text-red",
  Expired: "border-edge text-ink-faint",
};

function robinhoodDayTone(state: RobbyState | null): number | null {
  const account = state?.snapshot?.accounts.find((row) => row.account === "mcp" || row.account === "individual");
  if (!account?.peak_equity_usd) return null;
  return account.equity_usd - account.peak_equity_usd;
}

async function readError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error || res.statusText || "Request failed";
}

function IdeaCard({
  idea,
  now,
  busy,
  muted,
  onApprove,
  onReject,
}: {
  idea: RobbyIdea;
  now: Date;
  busy: boolean;
  muted?: boolean;
  onApprove: (idea: RobbyIdea) => void;
  onReject: (idea: RobbyIdea) => void;
}) {
  const rejectable = idea.status === "pending" && !isPastExpiry(idea, now);
  const advice = !isAlpacaPaperAccount(idea.account);
  const approvable = canApprove(idea, now);
  const orderLabel = idea.call === "buy" ? "BUY" : idea.call === "trim" ? "TRIM" : "SELL";
  const badge = statusBadge(idea);
  const who = actionedBy(idea);
  const when = ideaTimestamp(idea);
  const optionLine = idea.options ? optionHeadline(idea.options) : null;
  const size = sizeLine(idea);
  const price = priceLine(idea);
  const actionTone = idea.call === "buy" ? "text-green" : idea.call === "sell" || idea.call === "trim" ? "text-red" : "text-ink";
  const reduce = useReducedMotion();

  return (
    <motion.article
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: muted ? 0.7 : 1, y: 0 }}
      className="rounded-2xl border border-white/10 bg-black/20 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.16em] uppercase", BADGE_TONE[badge])}>
          {badge}
        </span>
        {who && <span className="text-[11px] text-ink-dim">{who}</span>}
        {advice && <span className="font-mono text-[11px] text-ink-dim">{accountLabel(idea.account)}</span>}
        {advice && (
          <span className="text-[11px] text-violet">{idea.account === "individual" ? "Advice only, trade it yourself" : "Advice only"}</span>
        )}
        <time className="ml-auto font-mono text-[11px] text-ink-faint" dateTime={when} title={localStamp(when)}>
          {relativeTime(when, now)} · {localStamp(when)}
        </time>
      </div>
      <h3 className="mt-2 font-display text-sm tracking-[0.04em] text-ink">
        <span className={actionTone}>{actionWord(idea.call)}</span> {idea.ticker}
      </h3>
      {optionLine && <p className="mt-1 text-sm text-ink">{optionLine}</p>}
      {(size || price) && (
        <p className="mt-1 font-mono text-xs text-ink-dim">
          {[size, price].filter(Boolean).join(" · ")}
        </p>
      )}
      {idea.status === "approved" && (
        <p className="mt-1 text-xs text-cyan">
          {idea.alpaca_status ? `Open order · ${idea.alpaca_status.replaceAll("_", " ")}` : "Open order working at Alpaca."}
        </p>
      )}
      <p className="mt-2 text-sm text-ink">{idea.thesis}</p>
      {idea.risks && idea.status === "pending" && <p className="mt-1 text-sm text-ink-dim">Risks: {idea.risks}</p>}
      {idea.status === "failed" && idea.failure_reason && <p className="mt-1 text-sm text-red">{idea.failure_reason}</p>}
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
    </motion.article>
  );
}

function IdeaGroup({
  title,
  hint,
  empty,
  ideas,
  now,
  busy,
  muted,
  collapsible = false,
  onApprove,
  onReject,
}: {
  title: string;
  hint?: string;
  empty?: string;
  ideas: RobbyIdea[];
  now: Date;
  busy: boolean;
  muted?: boolean;
  collapsible?: boolean;
  onApprove: (idea: RobbyIdea) => void;
  onReject: (idea: RobbyIdea) => void;
}) {
  const [open, setOpen] = useState(!collapsible);
  const panelId = useId();
  const reduce = useReducedMotion();
  if (ideas.length === 0 && !empty) return null;

  const list =
    ideas.length === 0 ? (
      <p className="text-sm text-ink-faint">{empty}</p>
    ) : (
      ideas.map((idea) => (
        <IdeaCard key={idea.id} idea={idea} now={now} busy={busy} muted={muted} onApprove={onApprove} onReject={onReject} />
      ))
    );

  if (!collapsible) {
    return (
      <div className="space-y-3">
        <div>
          <div className="label">{title}</div>
          {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
        </div>
        {list}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown className={cn("size-3.5 shrink-0 text-ink-faint transition-transform", open ? "rotate-0" : "-rotate-90")} aria-hidden />
        <span className="label">{title}</span>
        <span className="ml-auto font-mono text-[11px] text-ink-faint">{ideas.length}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panelId}
            key={`${title}-body`}
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduce ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3 overflow-hidden"
          >
            {hint && <p className="text-xs text-ink-faint">{hint}</p>}
            {list}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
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
      <motion.div initial={{ y: 16 }} animate={{ y: 0 }} exit={{ y: 16 }} className="glass hud w-full max-w-md space-y-4 !bg-[#070b16]/95 p-5">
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
        <p className="font-display text-sm tracking-[0.04em] text-ink">
          {actionWord(idea.call)} {idea.ticker}
        </p>
        {idea.options && <p className="text-sm text-ink">{optionHeadline(idea.options)}</p>}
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

function RobbyNotes({ notes, weekly }: { notes: ChatLine[]; weekly: ChatLine | null }) {
  if (!weekly && notes.length === 0) return null;
  const recent = notes.slice(-6).reverse();
  return (
    <div className="glass hud space-y-3 p-4">
      <div className="label">Robby notes</div>
      {weekly && (
        <div className="rounded-sm border border-violet/40 bg-violet/10 p-3">
          <div className="label !text-violet">Winnings and learnings</div>
          <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{weekly.body}</p>
        </div>
      )}
      {recent.map((note) => (
        <div key={note.id} className="rounded-sm border border-white/10 bg-black/30 p-3">
          <div className="label mb-1 !text-[9px]">{note.account ? accountLabel(note.account) : "Robby"}</div>
          <p className="whitespace-pre-wrap break-words text-sm text-ink">{note.body}</p>
        </div>
      ))}
    </div>
  );
}

function RobinhoodBook({
  state,
  ideas,
  notes,
  now,
}: {
  state: RobbyState | null;
  ideas: ReactNode;
  notes: ReactNode;
  now: Date;
}) {
  const freshness = snapshotFreshness(state?.snapshot?.as_of, now);
  const accounts = (state?.snapshot?.accounts ?? []).filter((account) => !isAlpacaPaperAccount(account.account));
  const equity = accounts.reduce((n, account) => n + account.equity_usd, 0);
  const cash = accounts.reduce((n, account) => n + account.cash_usd, 0);
  const peak = accounts.reduce((n, account) => n + (account.peak_equity_usd ?? account.equity_usd), 0);
  const stocks = accounts.reduce((n, account) => n + account.holdings.reduce((sum, holding) => sum + holding.market_value_usd, 0), 0);
  const vsPeak = peak > 0 ? equity - peak : 0;
  const holdings = accounts
    .flatMap((account) => account.holdings.map((holding) => ({ ...holding, account: account.account })))
    .sort((a, b) => b.market_value_usd - a.market_value_usd);
  const [picked, setPicked] = useState<PositionTab | null>(null);
  const grouped = {
    stocks: holdings.filter((holding) => positionTab({ symbol: holding.ticker, asset_class: holding.asset_class }) === "stocks"),
    options: holdings.filter((holding) => positionTab({ symbol: holding.ticker, asset_class: holding.asset_class }) === "options"),
    etfs: holdings.filter((holding) => positionTab({ symbol: holding.ticker, asset_class: holding.asset_class }) === "etfs"),
    crypto: holdings.filter((holding) => positionTab({ symbol: holding.ticker, asset_class: holding.asset_class }) === "crypto"),
  };
  const counts = {
    stocks: grouped.stocks.length,
    options: grouped.options.length,
    etfs: grouped.etfs.length,
    crypto: grouped.crypto.length,
  };
  const tab = picked ?? defaultPositionTab(counts);
  const shown = grouped[tab];
  const emptyTab = { stocks: "No stocks.", options: "No options.", etfs: "No ETFs.", crypto: "No crypto." }[tab];

  return (
    <div className="grid gap-4 xl:grid-cols-2 xl:items-stretch">
      <div className="glass hud order-1 h-full min-w-0 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="label">Investing · Robinhood</div>
          <span className="text-[11px] text-violet">Advice only</span>
        </div>
        <p className={cn("mt-1 text-[11px]", freshness?.stale || !freshness ? "text-amber" : "text-ink-faint")} role="status">
          {freshness
            ? freshness.stale
              ? `${freshness.label}. Not updated since then, so these figures may be out of date.`
              : freshness.label
            : "No Robinhood snapshot yet."}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-white/8 bg-black/20 px-3 py-2">
            <div className="label !text-[9px]">Equity</div>
            <Odometer text={usd(equity)} className="mt-1 text-[15px] font-semibold text-ink" />
          </div>
          <div className="rounded-2xl border border-white/8 bg-black/20 px-3 py-2">
            <div className="label !text-[9px]">Vs peak</div>
            <Odometer text={`${vsPeak >= 0 ? "+" : "−"}${usd(Math.abs(vsPeak))}`} className={cn("mt-1 text-[15px] font-semibold", vsPeak < 0 ? "text-red" : "text-green")} />
          </div>
          <div className="rounded-2xl border border-white/8 bg-black/20 px-3 py-2">
            <div className="label !text-[9px]">Cash</div>
            <Odometer text={usd(cash)} className="mt-1 text-[15px] font-semibold text-ink" />
          </div>
          <div className="rounded-2xl border border-white/8 bg-black/20 px-3 py-2">
            <div className="label !text-[9px]">Accounts</div>
            <div className="mt-1 text-[15px] font-semibold tabular-nums text-ink">{accounts.length || "—"}</div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <RobbyFigure dayPl={robinhoodDayTone(state)} status="Watching Robinhood" compact />
          <AllocationRing stocks={stocks} spreads={0} cash={cash} />
        </div>
      </div>
      <div className="glass hud order-2 h-full min-w-0 p-4" aria-label="Your positions">
        <div className="text-[17px] font-semibold text-ink">Positions</div>
        <PositionTabs id="robinhood-positions" value={tab} counts={counts} onChange={setPicked} />
        {shown.length === 0 ? (
          <p className="mt-3 text-sm text-ink-faint">{holdings.length === 0 ? "No holdings in this snapshot." : emptyTab}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {shown.map((holding) => (
              <li key={`${holding.account}-${holding.ticker}`} className="flex items-center justify-between gap-3 rounded-xl px-1 py-1.5">
                <span>
                  <span className="block text-[15px] font-semibold text-ink">{holding.ticker}</span>
                  <span className="block text-[12px] text-ink-dim">{accountLabel(holding.account)}</span>
                </span>
                <span className="text-[13px] font-semibold tabular-nums text-ink">{usd(holding.market_value_usd)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="order-3 min-w-0 xl:col-span-2 space-y-4">
        {notes}
        {ideas}
      </div>
    </div>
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
  const [closedOpen, setClosedOpen] = useState(false);
  const ideasOpen = useSyncExternalStore(subscribePaperIdeasOpen, getPaperIdeasOpen, getPaperIdeasOpenServer);
  const panelId = useId();
  const reduce = useReducedMotion();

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
  const tab = lane === "paper" ? ({ lane: "paper", paperAccount } as const) : ({ lane: "advice" } as const);
  const tabNotes = notesForTab(state?.notes ?? [], tab);
  const tabWeekly = weeklyForTab(state?.notes ?? [], tab) ?? (lane === "paper" && paperAccount === "alpaca_paper" ? (state?.weekly ?? null) : null);
  const paperGroups = groupPaperIdeas(ideas);
  const counts = paperIdeaCounts(ideas);
  const adviceOpen = ideas.filter((idea) => idea.status === "pending" || idea.status === "approved");
  const adviceEarlier = ideas.filter((idea) => idea.status !== "pending" && idea.status !== "approved").slice(0, 8);
  const collapsed = lane === "paper" && !ideasOpen;

  const onApprove = (next: RobbyIdea) => {
    setConfirmError(null);
    setBanner(null);
    setConfirmingId(next.id);
  };

  return (
    <section className={cn("space-y-4", lane === "paper" && "h-full")} aria-label="Robby">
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
      {lane === "advice" ? (
        <RobinhoodBook
          state={state}
          now={now}
          notes={<RobbyNotes notes={tabNotes} weekly={tabWeekly} />}
          ideas={
            <div className="glass hud space-y-4 p-4">
              <div className="label">Advice</div>
              {adviceOpen.length === 0 && <p className="text-sm text-ink-faint">No advice.</p>}
              {adviceOpen.map((idea) => (
                <IdeaCard key={idea.id} idea={idea} now={now} busy={busy} onApprove={onApprove} onReject={(next) => void reject(next)} />
              ))}
              {adviceEarlier.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="label">Earlier</div>
                  {adviceEarlier.map((idea) => (
                    <IdeaCard key={idea.id} idea={idea} now={now} busy={busy} onApprove={() => {}} onReject={() => {}} />
                  ))}
                </div>
              )}
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          <RobbyNotes notes={tabNotes} weekly={tabWeekly} />
          <div className={cn("glass hud h-full", collapsed ? "p-3" : "space-y-4 p-4")}>
            <button
              type="button"
              className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-left"
              aria-expanded={ideasOpen}
              aria-controls={panelId}
              onClick={() => setPaperIdeasOpen(!ideasOpen)}
            >
              <ChevronDown className={cn("size-4 shrink-0 text-cyan transition-transform", ideasOpen ? "rotate-0" : "-rotate-90")} aria-hidden />
              <span className="label whitespace-nowrap">Paper ideas</span>
              <span className="rounded-sm border border-amber/50 px-1.5 py-0.5 font-display text-[9px] tracking-[0.16em] text-amber">PAPER</span>
              {collapsed && (
                <span className="basis-full pl-6 font-mono text-[11px] leading-snug text-ink-dim sm:ml-auto sm:basis-auto sm:pl-0">
                  {state == null ? "Loading…" : paperIdeaCountSummary(counts)}
                </span>
              )}
            </button>
            <AnimatePresence initial={false}>
              {!collapsed && (
                <motion.div
                  id={panelId}
                  key="paper-ideas-body"
                  initial={reduce ? false : { height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={reduce ? undefined : { height: 0, opacity: 0 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4 overflow-hidden"
                >
                  <p className="text-sm text-ink-dim">
                    Ideas wait for your review. Actioned trades are orders already sent on the Alpaca {SLOT_LABEL[slot]} paper account.
                  </p>
                  {state == null ? (
                    <span className="label animate-pulse">Loading ideas…</span>
                  ) : (
                    <>
                      <IdeaGroup
                        title="Ideas · not yet traded"
                        hint="Pending proposals waiting for you to approve or reject."
                        empty={`No ideas waiting on the ${SLOT_LABEL[slot]} account.`}
                        ideas={paperGroups.ideas}
                        now={now}
                        busy={busy}
                        onApprove={onApprove}
                        onReject={(next) => void reject(next)}
                      />
                      <IdeaGroup
                        title="Actioned by Robby · working"
                        hint="Orders already placed. These are still open at Alpaca."
                        ideas={paperGroups.working}
                        now={now}
                        busy={busy}
                        collapsible
                        onApprove={() => {}}
                        onReject={() => {}}
                      />
                      <IdeaGroup
                        title="Actioned by Robby · filled"
                        hint="Orders that already filled."
                        ideas={paperGroups.filled}
                        now={now}
                        busy={busy}
                        collapsible
                        onApprove={() => {}}
                        onReject={() => {}}
                      />
                      {paperGroups.closed.length > 0 && (
                        <div className="space-y-3 border-t border-edge/60 pt-3">
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 text-left"
                            aria-expanded={closedOpen}
                            onClick={() => setClosedOpen((open) => !open)}
                          >
                            <ChevronDown className={cn("size-3.5 shrink-0 text-ink-faint transition-transform", closedOpen ? "rotate-0" : "-rotate-90")} aria-hidden />
                            <span className="label">Closed · rejected, failed, expired</span>
                            <span className="ml-auto font-mono text-[11px] text-ink-faint">{paperGroups.closed.length}</span>
                          </button>
                          {closedOpen &&
                            paperGroups.closed.slice(0, 8).map((idea) => (
                              <IdeaCard key={idea.id} idea={idea} now={now} busy={busy} muted onApprove={() => {}} onReject={() => {}} />
                            ))}
                        </div>
                      )}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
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
