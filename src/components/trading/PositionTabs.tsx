"use client";

import { POSITION_TAB_LABEL, POSITION_TABS, type PositionTab } from "@/lib/portfolio";
import { GlassTabs } from "./GlassTabs";

/** Four-way switch for the Trading positions list. */
export function PositionTabs({
  id,
  value,
  counts,
  onChange,
}: {
  id: string;
  value: PositionTab;
  counts: Record<PositionTab, number>;
  onChange: (tab: PositionTab) => void;
}) {
  return (
    <GlassTabs
      id={id}
      label="Position type"
      value={value}
      onChange={onChange}
      className="mt-3"
      options={POSITION_TABS.map((tab) => ({ id: tab, label: `${POSITION_TAB_LABEL[tab]} (${counts[tab]})` }))}
    />
  );
}
