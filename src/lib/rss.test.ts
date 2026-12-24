import assert from "node:assert/strict";
import test from "node:test";
import { cleanText, feedDate, parseFeed, safeUrl } from "./rss";

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Top</title>
<item><title><![CDATA[Stocks rise &amp; bonds slip]]></title><link>https://example.com/a?x=1&amp;y=2</link>
<description>&lt;p&gt;Markets &lt;b&gt;climb&lt;/b&gt; into the holiday.&lt;/p&gt;</description>
<pubDate>Thu, 24 Dec 2026 20:00:00 GMT</pubDate><guid isPermaLink="false">abc-1</guid></item>
<item><title>No link here</title><link>javascript:alert(1)</link><pubDate>2026-12-19 16:54:21</pubDate></item>
<item><title></title><link>https://example.com/empty</link></item>
</channel></rss>`;

test("parseFeed reads RSS items, cleans text, and drops unsafe links", () => {
  const items = parseFeed(RSS);
  assert.equal(items.length, 2);
  assert.equal(items[0]?.title, "Stocks rise & bonds slip");
  assert.equal(items[0]?.url, "https://example.com/a?x=1&y=2");
  assert.equal(items[0]?.summary, "Markets climb into the holiday.");
  assert.equal(items[0]?.publishedAt, "2026-12-24T20:00:00.000Z");
  assert.equal(items[0]?.guid, "abc-1");
  assert.equal(items[1]?.url, null);
  assert.equal(items[1]?.publishedAt, "2026-12-19T16:54:21.000Z");
});

test("parseFeed reads Atom entries", () => {
  const atom = `<feed><entry><title>Fed holds</title><link rel="alternate" href="https://example.com/fed"/>
<updated>2026-12-24T15:00:00-05:00</updated><id>tag:1</id><summary>Rates unchanged.</summary></entry></feed>`;
  const [item] = parseFeed(atom);
  assert.equal(item?.title, "Fed holds");
  assert.equal(item?.url, "https://example.com/fed");
  assert.equal(item?.publishedAt, "2026-12-24T20:00:00.000Z");
  assert.equal(item?.summary, "Rates unchanged.");
});

test("helpers", () => {
  assert.equal(cleanText("A&#39;s &#x2014; B"), "A's — B");
  assert.equal(safeUrl("ftp://example.com"), null);
  assert.equal(feedDate("not a date"), null);
  assert.equal(parseFeed(RSS, 1).length, 1);
});
