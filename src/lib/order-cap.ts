/** Live orders use ALPACA_MAX_ORDER_USD (default 1000). Paper orders use ALPACA_PAPER_MAX_ORDER_USD (default 5000). */
export function liveOrderCapUsd(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

export function paperOrderCapUsd(raw: string | undefined, fallback = 5000): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function orderCapUsd(mode: "paper" | "live", env: { live?: string; paper?: string } = {}): number {
  return mode === "live" ? liveOrderCapUsd(env.live) : paperOrderCapUsd(env.paper);
}
