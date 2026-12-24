"use client";

import { ALPACA_SLOTS, SLOT_LABEL, type AlpacaSlot } from "@/lib/alpaca-accounts";
import { GlassTabs } from "./GlassTabs";

/** Switches the Alpaca tab between the $100k and $1k paper books. It is not shown on the Robinhood tab. */
export function PaperAccountSwitch({ value, onChange }: { value: AlpacaSlot; onChange: (slot: AlpacaSlot) => void }) {
  return (
    <GlassTabs
      id="paper-book"
      label="Alpaca paper account"
      value={value}
      onChange={onChange}
      options={ALPACA_SLOTS.map((slot) => ({ id: slot, label: SLOT_LABEL[slot] }))}
    />
  );
}
