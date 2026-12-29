import type { AlpacaSlot } from "@/lib/alpaca-accounts";

/** Shared research watchlist. One list for both Alpaca paper books. */
export const WATCHLIST_SLEEVES = ["core", "unicorn", "option", "day", "multiple"] as const;
export type WatchlistSleeve = (typeof WATCHLIST_SLEEVES)[number];

export const WATCHLIST_STATUSES = ["watching", "bought", "passed", "removed"] as const;
export type WatchlistStatus = (typeof WATCHLIST_STATUSES)[number];

/** Portfolio sleeves. Guideline targets arrive in the payload and can change. */
export const MIX_SLEEVES = ["core", "unicorn", "options", "day"] as const;
export type MixSleeve = (typeof MIX_SLEEVES)[number];

export const MIX_SLEEVE_LABEL: Record<MixSleeve, string> = {
  core: "Core",
  unicorn: "Unicorn",
  options: "Options",
  day: "Day-trade cash",
};

export const WATCHLIST_SLEEVE_LABEL: Record<WatchlistSleeve, string> = {
  core: "Core",
  unicorn: "Unicorn",
  option: "Option",
  day: "Day",
  multiple: "Multiple",
};

export interface WatchlistEntry {
  ticker: string;
  sleeve_fit: WatchlistSleeve;
  source: string;
  added_at: string;
  thesis: string;
  buy_trigger: string;
  kill_signal: string;
  catalyst: string | null;
  catalyst_date: string | null;
  status: WatchlistStatus;
  last_reviewed: string;
  current_price: number | null;
  distance_to_trigger: number | null;
}

export interface WatchlistSnapshot {
  as_of: string;
  entries: WatchlistEntry[];
  updated_at: string;
}

export interface SleeveWeight {
  sleeve: MixSleeve;
  actual: number;
  target: number;
}

export interface SleeveMixSnapshot {
  account: AlpacaSlot;
  as_of: string;
  note: string | null;
  sleeves: SleeveWeight[];
  updated_at: string;
}

export interface AlpacaDesk {
  account: AlpacaSlot;
  watchlist: WatchlistSnapshot | null;
  sleeves: SleeveMixSnapshot | null;
  watchlist_ready: boolean;
  sleeves_ready: boolean;
}
