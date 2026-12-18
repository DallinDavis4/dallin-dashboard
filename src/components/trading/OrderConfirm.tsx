"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { SLOT_LABEL } from "@/lib/alpaca-accounts";
import { announce, describe, onStage, sendCancel, sendOption, sendOrder, type Staged, usd } from "@/lib/trading-client";

/**
 * The only way an order or cancel reaches Alpaca: Dallin taps Confirm here. Orders staged by
 * Jarvis or by the ticket both land on this sheet.
 */
export function OrderConfirm() {
  const [staged, setStaged] = useState<Staged | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      onStage((s) => {
        setStaged(s);
        setError(null);
      }),
    [],
  );

  const close = (said?: string) => {
    if (said) announce(said);
    setStaged(null);
    setError(null);
  };

  const confirm = async () => {
    if (!staged) return;
    setBusy(true);
    setError(null);
    try {
      const slot = staged.slot ?? "100k";
      if (staged.kind === "order") {
        const o = await sendOrder(staged.preview, slot);
        close(`Dallin confirmed. Order sent to Alpaca ${SLOT_LABEL[slot]}: ${describe(staged.preview)}. Status: ${o.status}.`);
      } else if (staged.kind === "option") {
        const o = await sendOption(staged.preview, slot);
        close(`Dallin confirmed. Option order sent to Alpaca ${SLOT_LABEL[slot]}: ${staged.label}. Status: ${o.status}.`);
      } else {
        await sendCancel(staged.order.id, slot);
        close(`Dallin confirmed. Cancel sent for the ${staged.order.side} order on ${staged.order.symbol}.`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      announce(`Alpaca refused it: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const mode = staged?.kind === "order" || staged?.kind === "option" ? staged.preview.mode : staged?.mode;
  const live = mode === "live";

  return (
    <AnimatePresence>
      {staged && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 grid place-items-end bg-black/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:place-items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm order"
        >
          <motion.div
            initial={{ y: 24 }}
            animate={{ y: 0 }}
            exit={{ y: 24 }}
            className="glass hud w-full max-w-sm space-y-4 !bg-[#070b16]/95 p-5 shadow-[0_0_60px_-10px_rgba(60,242,255,0.4)]"
          >
            <div className="flex items-center justify-between">
              <div className="label">{staged.kind === "cancel" ? "Confirm cancel" : "Confirm order"}</div>
              <span
                className={`rounded-sm border px-1.5 py-0.5 font-display text-[9px] tracking-[0.2em] ${live ? "border-red/60 text-red" : "border-amber/50 text-amber"}`}
              >
                {live ? "LIVE · REAL MONEY" : `PAPER · ${SLOT_LABEL[staged.slot ?? "100k"]}`}
              </span>
            </div>
            {staged.kind === "order" ? (
              <>
                <p className="font-display text-base tracking-[0.08em] text-ink">{describe(staged.preview)}</p>
                <dl className="grid grid-cols-2 gap-y-1 text-sm">
                  <dt className="text-ink-faint">{staged.preview.type === "limit" ? "Limit price" : "Last price"}</dt>
                  <dd className="text-right font-mono text-ink">{staged.preview.price !== null ? usd(staged.preview.price) : "—"}</dd>
                  <dt className="text-ink-faint">Estimated total</dt>
                  <dd className="text-right font-mono text-ink">{usd(staged.preview.estimated_usd)}</dd>
                  <dt className="text-ink-faint">Good for</dt>
                  <dd className="text-right text-ink">Today</dd>
                </dl>
                {!staged.preview.market_open && (
                  <p className="text-sm text-amber">The market is closed. It will be queued for the next open.</p>
                )}
              </>
            ) : staged.kind === "option" ? (
              <>
                <p className="font-display text-base tracking-[0.08em] text-ink">{staged.label}</p>
                <dl className="grid grid-cols-2 gap-y-1 text-sm">
                  <dt className="text-ink-faint">Contract</dt>
                  <dd className="text-right font-mono text-ink">{staged.preview.symbol}</dd>
                  <dt className="text-ink-faint">Limit per share</dt>
                  <dd className="text-right font-mono text-ink">{usd(staged.preview.limit_price)}</dd>
                  <dt className="text-ink-faint">Max cost</dt>
                  <dd className="text-right font-mono text-ink">{usd(staged.preview.estimated_usd)}</dd>
                  <dt className="text-ink-faint">Good for</dt>
                  <dd className="text-right text-ink">Today</dd>
                </dl>
                {!staged.preview.market_open && (
                  <p className="text-sm text-amber">The market is closed. It will be queued for the next open.</p>
                )}
              </>
            ) : (
              <p className="font-display text-base tracking-[0.08em] text-ink">
                Cancel {staged.order.side} {staged.order.qty ?? (staged.order.notional ? usd(staged.order.notional) : "")} {staged.order.symbol}
              </p>
            )}
            {error && <p className="text-sm text-red">{error}</p>}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => close(`Dallin declined it on screen. Nothing was sent.`)}
                disabled={busy}
                className="flex-1 rounded-sm border border-edge px-3 py-2.5 font-display text-[11px] tracking-[0.25em] text-ink-dim hover:text-ink"
              >
                BACK
              </button>
              <button
                type="button"
                onClick={() => void confirm()}
                disabled={busy}
                className={`flex-1 rounded-sm border px-3 py-2.5 font-display text-[11px] tracking-[0.25em] transition disabled:opacity-50 ${
                  live ? "border-red/60 bg-red/15 text-red hover:bg-red/25" : "border-cyan/50 bg-cyan/10 text-cyan hover:bg-cyan/20"
                }`}
              >
                {busy ? "SENDING…" : "CONFIRM"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
