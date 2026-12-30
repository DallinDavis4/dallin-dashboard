import type { Card } from "@/lib/types";

/** Every sector that has at least one card, A to Z. */
export function sectorNames(cards: Card[]): string[] {
  return [...new Set(cards.map((c) => c.section))].sort();
}

/** Cards in a sector, or all cards for `null`. */
export function sectorCount(cards: Card[], s: string | null): number {
  return s ? cards.filter((c) => c.section === s).length : cards.length;
}

/** Cards in a sector that need attention (alert or attention status). */
export function sectorAlerts(cards: Card[], s: string): number {
  return cards.filter((c) => c.section === s && (c.status === "alert" || c.status === "attention")).length;
}
