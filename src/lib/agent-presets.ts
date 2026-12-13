import type { WritableTable } from "@/lib/types";

/** Agents the owner can issue tokens for, with what each may write. */
export const PRESETS: Record<string, { label: string; can_write: WritableTable[]; note: string }> = {
  "build-crew": {
    label: "Build crew (GitHub)",
    can_write: ["cards", "activity"],
    note: "Paste into GitHub › Settings › Secrets and variables › Actions as DASHBOARD_TOKEN.",
  },
  duet: { label: "Duet", can_write: ["cards", "activity", "metrics", "agents"], note: "Store in Duet's secret settings." },
  robby: { label: "Robby", can_write: ["activity", "agents"], note: "Store in Robby's secret settings." },
  "grok-news": { label: "Grok news", can_write: ["activity", "metrics", "agents"], note: "Store in the Grok agent's secret settings." },
};
