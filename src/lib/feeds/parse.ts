/** Pure parsers for the News & Leads feeds. No network, no server-only imports, so they are unit tested. */

const TICKER = /^[A-Z]{1,6}(\.[A-Z])?$/;
const MAX_TICKERS = 20;

/** Uppercased, de-duplicated, valid tickers only, at most 20. Items like "AVGO — AI networking" keep the first word. */
export function cleanTickers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const ticker = value.trim().split(/[\s,:–—]+|\s-\s/)[0]?.toUpperCase() ?? "";
    if (TICKER.test(ticker) && !out.includes(ticker)) out.push(ticker);
    if (out.length >= MAX_TICKERS) break;
  }
  return out;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function plain(s: string): string {
  return decodeEntities(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(xml: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(xml);
  return m ? plain(m[1]) : null;
}

export function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export type RssItem = { title: string; url: string | null; summary: string | null; publishedAt: string | null };

/** RSS 2.0 items: title, link (or guid), description and pubDate. Untitled items are dropped. */
export function parseRss(xml: string, limit = 20): RssItem[] {
  const items: RssItem[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const block = m[0];
    const title = tag(block, "title");
    if (!title) continue;
    const date = tag(block, "pubDate");
    const ms = date ? Date.parse(date) : NaN;
    const summary = tag(block, "description");
    items.push({
      title,
      url: safeUrl(tag(block, "link")) ?? safeUrl(tag(block, "guid")),
      summary: summary ? (summary.length > 240 ? `${summary.slice(0, 237).trimEnd()}…` : summary) : null,
      publishedAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    });
    if (items.length >= limit) break;
  }
  return items;
}

/** SEC forms worth a lead: current reports, quarterly and annual reports, insider trades, and 5%+ stakes. */
export const SEC_FORMS: Record<string, string> = {
  "8-K": "Current report (material event)",
  "10-Q": "Quarterly report",
  "10-K": "Annual report",
  "4": "Insider trade (Form 4)",
  "SC 13D": "Activist 5%+ stake",
  "SC 13D/A": "Activist stake amended",
  "SC 13G": "Passive 5%+ stake",
  "SC 13G/A": "Passive stake amended",
};

export type SecFiling = {
  ticker: string;
  form: string;
  label: string;
  filedAt: string;
  url: string;
  accession: string;
  description: string | null;
};

type Recent = {
  accessionNumber?: unknown[];
  form?: unknown[];
  filingDate?: unknown[];
  acceptanceDateTime?: unknown[];
  primaryDocument?: unknown[];
  primaryDocDescription?: unknown[];
};

/** Recent filings of the forms above from an SEC submissions document, filed on or after `sinceMs`. */
export function parseSecSubmissions(json: unknown, ticker: string, cik: number, sinceMs: number, limit = 5): SecFiling[] {
  const recent = (json as { filings?: { recent?: Recent } } | null)?.filings?.recent;
  if (!recent || !Array.isArray(recent.form)) return [];
  const out: SecFiling[] = [];
  for (let i = 0; i < recent.form.length && out.length < limit; i++) {
    const form = String(recent.form[i] ?? "");
    const label = SEC_FORMS[form];
    if (!label) continue;
    const accession = String(recent.accessionNumber?.[i] ?? "");
    const doc = String(recent.primaryDocument?.[i] ?? "");
    const accepted = String(recent.acceptanceDateTime?.[i] ?? "");
    const day = String(recent.filingDate?.[i] ?? "");
    const ms = Date.parse(accepted) || Date.parse(day);
    if (!Number.isFinite(ms) || ms < sinceMs) continue;
    if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^[\w.\-/]+$/.test(doc)) continue;
    const description = String(recent.primaryDocDescription?.[i] ?? "").trim();
    out.push({
      ticker,
      form,
      label,
      filedAt: new Date(ms).toISOString(),
      url: `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}/${doc}`,
      accession,
      description: description && description.toUpperCase() !== form ? description : null,
    });
  }
  return out;
}

/** Ticker to CIK from SEC's company_tickers.json ({"0": {"cik_str": 320193, "ticker": "AAPL", ...}, ...}). */
export function parseCikMap(json: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!json || typeof json !== "object") return map;
  for (const row of Object.values(json as Record<string, unknown>)) {
    const r = row as { cik_str?: unknown; ticker?: unknown };
    const cik = Number(r?.cik_str);
    if (typeof r?.ticker === "string" && Number.isInteger(cik) && cik > 0) map.set(r.ticker.toUpperCase(), cik);
  }
  return map;
}
