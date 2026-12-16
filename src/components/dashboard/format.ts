export const STATUS_COLOR: Record<string, string> = {
  ok: "var(--color-green)",
  done: "var(--color-green)",
  active: "var(--color-cyan)",
  attention: "var(--color-amber)",
  alert: "var(--color-red)",
  idle: "var(--color-ink-faint)",
  busy: "var(--color-violet)",
  down: "var(--color-red)",
};

export function statusColor(s: string) {
  return STATUS_COLOR[s] ?? "var(--color-ink-dim)";
}

const MT = "America/Denver";

/** Mountain Time on a 12-hour clock, like "10:43 PM". */
export function mtTime(iso: string | number | Date, withSeconds = false) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: MT,
    hour: "numeric",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
    hour12: true,
  }).format(new Date(iso));
}

/** The header clock: "10:43:31" and "PM" apart, so the PM can be set smaller. */
export function mtClock(ms: number): { time: string; period: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MT,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).formatToParts(new Date(ms));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "";
  return { time: `${get("hour")}:${get("minute")}:${get("second")}`, period: get("dayPeriod").toUpperCase() };
}

/** Whole US dollars with cents, like "$97,018.83" or "-$892.12". */
export function usd(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}

export function mtDate(d: Date) {
  return new Intl.DateTimeFormat("en-US", { timeZone: MT, weekday: "short", month: "short", day: "2-digit" })
    .format(d)
    .toUpperCase();
}

export function ago(iso: string | null, now: number) {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
