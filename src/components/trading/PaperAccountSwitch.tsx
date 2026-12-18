"use client";

import { ALPACA_SLOTS, SLOT_LABEL, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { cn } from "@/lib/utils";

/** Switches the Alpaca tab between the $100k and $1k paper books. It is not shown on the Robinhood tab. */
export function PaperAccountSwitch({ value, onChange }: { value: AlpacaSlot; onChange: (slot: AlpacaSlot) => void }) {
  return (
    <div role="tablist" aria-label="Alpaca paper account" className="glass hud grid grid-cols-2 gap-1 p-1">
      {ALPACA_SLOTS.map((slot) => {
        const selected = value === slot;
        return (
          <button
            key={slot}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(slot)}
            className={cn(
              "rounded-sm px-2 py-2.5 font-display text-[12px] tracking-[0.18em] transition",
              selected ? "bg-cyan/15 text-cyan" : "text-ink-faint hover:text-ink",
            )}
          >
            {SLOT_LABEL[slot]}
          </button>
        );
      })}
    </div>
  );
}
