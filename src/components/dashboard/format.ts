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

export function mtTime(iso: string | number | Date, withSeconds = false) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: MT,
    hour: "2-digit",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
    hour12: false,
  }).format(new Date(iso));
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
