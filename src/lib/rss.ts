/** Tiny RSS 2.0 / Atom reader for public news feeds. Pure, so it runs in tests and on the server. */

export type RssItem = {
  title: string;
  url: string | null;
  publishedAt: string | null;
  summary: string | null;
  guid: string | null;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Text inside a tag: CDATA unwrapped, entities decoded, any HTML removed, whitespace collapsed. */
export function cleanText(raw: string | null | undefined): string {
  if (!raw) return "";
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Decode first so escaped HTML (&lt;p&gt;) is removed too, then decode once more for what was inside it.
  const once = decodeEntities(unwrapped);
  return decodeEntities(once.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? m[1] : null;
}

function atomLink(block: string): string | null {
  const links = block.match(/<link\b[^>]*>/gi) ?? [];
  for (const link of links) {
    const href = /href\s*=\s*"([^"]+)"/i.exec(link)?.[1] ?? /href\s*=\s*'([^']+)'/i.exec(link)?.[1];
    if (!href) continue;
    const rel = /rel\s*=\s*["']([^"']+)["']/i.exec(link)?.[1];
    if (!rel || rel === "alternate") return href;
  }
  return null;
}

/** Only plain web links get through. */
export function safeUrl(raw: string | null | undefined): string | null {
  const text = cleanText(raw);
  if (!text) return null;
  try {
    const u = new URL(text);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Feed dates to ISO. Handles RFC 822 ("Thu, 24 Dec 2026 20:00:00 GMT"), ISO 8601, and
 * Investing.com's "2026-12-19 16:54:21" (no zone, read as UTC). Unreadable dates are null.
 */
export function feedDate(raw: string | null | undefined): string | null {
  const text = cleanText(raw);
  if (!text) return null;
  const bare = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(text);
  const ms = Date.parse(bare ? `${bare[1]}T${bare[2]}Z` : text);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function shorten(s: string, max = 220): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 80 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function parseFeed(xml: string, maxItems = 25): RssItem[] {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  const items: RssItem[] = [];
  for (const block of blocks) {
    const title = cleanText(tag(block, "title"));
    if (!title) continue;
    const isAtom = /^<entry/i.test(block);
    const url = safeUrl(isAtom ? atomLink(block) : tag(block, "link")) ?? safeUrl(tag(block, "guid"));
    const summaryText = cleanText(tag(block, "description") ?? tag(block, "summary") ?? tag(block, "content"));
    items.push({
      title,
      url,
      publishedAt: feedDate(tag(block, "pubDate") ?? tag(block, "published") ?? tag(block, "updated") ?? tag(block, "dc:date")),
      summary: summaryText && summaryText !== title ? shorten(summaryText) : null,
      guid: cleanText(tag(block, "guid") ?? tag(block, "id")) || null,
    });
    if (items.length >= maxItems) break;
  }
  return items;
}
