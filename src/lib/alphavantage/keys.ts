import { AV_TTL_MS, type AvFn } from "./types";

const NUM = /^-?\d+(?:\.\d+)?$/;
const PCT = /^-?\d+(?:\.\d+)?%$/;

/** "05. price" -> price, "10. change percent" -> changePercent, "PERatio" -> peRatio. */
export function camelKey(raw: string): string {
  const stripped = raw.replace(/^\d+\.\s*/, "").trim();
  if (!stripped) return raw;
  const words = /[\s_-]/.test(stripped)
    ? stripped.split(/[\s_-]+/).filter(Boolean)
    : stripped
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([a-z])([A-Z]+)/g, "$1 $2")
        .split(/\s+/)
        .filter(Boolean);
  return words
    .map((part, i) => {
      const lower = part.toLowerCase();
      return i === 0 ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
}

/** Numbers and percents become numbers. "None" and "-" become null. Other strings stay strings. */
export function parseAvScalar(value: unknown): string | number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (s === "" || s === "None" || s === "-" || s.toLowerCase() === "n/a") return null;
  if (PCT.test(s)) return Number(s.slice(0, -1));
  if (NUM.test(s)) return Number(s);
  return s;
}

export function avCacheKey(fn: string, params: Record<string, string>): string {
  const parts = Object.keys(params)
    .filter((key) => {
      const lower = key.toLowerCase();
      return lower !== "apikey" && lower !== "api_key";
    })
    .sort()
    .map((key) => `${key}=${params[key]}`);
  const cacheKey = [fn, ...parts].join("|");
  if (cacheKey.length > 400) throw new Error("cache key too long");
  return cacheKey;
}

export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isFresh(fn: AvFn, fetchedAt: number, now: number): boolean {
  const age = now - fetchedAt;
  return age >= -60_000 && age < AV_TTL_MS[fn];
}

/** Alpha Vantage publishes 20220410T013013 with no zone. Keep the clock time, do not invent one. */
export function avTimestamp(raw: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(raw.trim());
  if (!match) return raw;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
}

export function redact(text: string, secret?: string): string {
  let out = text.replace(/apikey=[^&\s"']+/gi, "apikey=redacted");
  if (secret && secret.length >= 4) out = out.split(secret).join("[redacted]");
  return out.slice(0, 300);
}

const DATA_KEYS = new Set([
  "Global Quote",
  "feed",
  "top_gainers",
  "top_losers",
  "most_actively_traded",
  "Meta Data",
  "Time Series (Daily)",
  "Symbol",
  "symbol",
  "annualEarnings",
  "quarterlyEarnings",
  "data",
  "holdings",
  "trades",
  "estimates",
  "transcript",
  "put_call_ratio_full_chain",
  "put_call_ratio_by_expiration",
]);

export function classifyBody(
  body: unknown,
): { kind: "rate_limit"; message: string } | { kind: "premium"; message: string } | { kind: "error"; message: string } | { kind: "data" } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { kind: "data" };
  const record = body as Record<string, unknown>;
  const note = typeof record.Note === "string" ? record.Note : "";
  const info = typeof record.Information === "string" ? record.Information : "";
  const err = typeof record["Error Message"] === "string" ? record["Error Message"] : "";
  const hasData =
    Object.keys(record).some((key) => DATA_KEYS.has(key) || key.startsWith("Technical Analysis:"));
  const blob = `${note}\n${info}\n${err}`.trim();
  if (!hasData && /premium|subscribe to a premium|not available with your|entitlement/i.test(blob) && !/call frequency|per day|spread out your requests|rate limit/i.test(blob)) {
    return { kind: "premium", message: (info || note || err).slice(0, 180) };
  }
  if (!hasData && (note || /thank you for using alpha vantage|call frequency|api call frequency|rate limit|spread out your requests|premium endpoint|per minute|per day/i.test(blob))) {
    return { kind: "rate_limit", message: (note || info).slice(0, 180) };
  }
  if (!hasData && (err || info)) return { kind: "error", message: (err || info).slice(0, 180) };
  return { kind: "data" };
}

/** Per-day refusals pause until the next UTC midnight. Other notes pause for a minute. */
export function cooldownMs(message: string, now: number): number {
  if (/per day|daily|25 requests|500 requests|call volume/i.test(message)) {
    const next = Date.parse(`${utcDay(now)}T00:00:00.000Z`) + 86_400_000;
    return Math.max(60_000, next - now);
  }
  return 60_000;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.length > 0)) rows.push(row);
  }
  return rows;
}

export function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}
