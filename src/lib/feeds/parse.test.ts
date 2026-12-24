import assert from "node:assert/strict";
import test from "node:test";
import { cleanTickers, parseCikMap, parseRss, parseSecSubmissions } from "./parse";

test("watchlist tickers are cleaned, de-duplicated and capped", () => {
  assert.deepEqual(cleanTickers(["avgo", "PLTR — data platform", "AVGO", "brk.b", "not a ticker!", 7, "TOOLONGX"]), ["AVGO", "PLTR", "BRK.B", "NOT"]);
  assert.deepEqual(cleanTickers("AVGO"), []);
  assert.equal(cleanTickers(Array.from({ length: 30 }, (_, i) => `T${String.fromCharCode(65 + (i % 26))}${i}`.replace(/\d/g, "") + String.fromCharCode(65 + Math.floor(i / 26)))).length, 20);
});

test("RSS items parse titles, CDATA, entities, links and dates", () => {
  const xml = `<rss><channel><title>MarketWatch</title>
    <item><title><![CDATA[Stocks rise & yields fall]]></title><link>https://www.marketwatch.com/story/a</link>
      <description>&lt;p&gt;The Dow gained 200 points.&lt;/p&gt;</description><pubDate>Thu, 24 Dec 2026 15:00:00 GMT</pubDate></item>
    <item><title>No link here</title><guid isPermaLink="true">https://www.marketwatch.com/story/b</guid></item>
    <item><title></title><link>https://x.test</link></item>
    <item><title>Bad link</title><link>javascript:alert(1)</link></item>
  </channel></rss>`;
  const items = parseRss(xml);
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    title: "Stocks rise & yields fall",
    url: "https://www.marketwatch.com/story/a",
    summary: "The Dow gained 200 points.",
    publishedAt: "2026-12-24T15:00:00.000Z",
  });
  assert.equal(items[1].url, "https://www.marketwatch.com/story/b");
  assert.equal(items[1].publishedAt, null);
  assert.equal(items[2].url, null);
});

test("SEC submissions keep recent filings of the forms that matter", () => {
  const json = {
    filings: {
      recent: {
        accessionNumber: ["0001045810-26-000101", "0001045810-26-000100", "0001045810-26-000099", "0001045810-25-000050"],
        form: ["4", "S-8", "8-K", "10-Q"],
        filingDate: ["2026-12-23", "2026-12-22", "2026-12-21", "2026-11-20"],
        acceptanceDateTime: ["2026-12-23T18:30:00.000Z", "2026-12-22T12:00:00.000Z", "2026-12-21T21:05:00.000Z", "2026-11-20T21:00:00.000Z"],
        primaryDocument: ["xslF345X05/wk-form4.xml", "s8.htm", "nvda-8k.htm", "q3.htm"],
        primaryDocDescription: ["4", "S-8", "Results of Operations", "10-Q"],
      },
    },
  };
  const filings = parseSecSubmissions(json, "NVDA", 1045810, Date.parse("2026-12-17T00:00:00Z"));
  assert.deepEqual(
    filings.map((f) => [f.form, f.url, f.description]),
    [
      ["4", "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000101/xslF345X05/wk-form4.xml", null],
      ["8-K", "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000099/nvda-8k.htm", "Results of Operations"],
    ],
  );
  assert.deepEqual(parseSecSubmissions({}, "NVDA", 1, 0), []);
});

test("SEC ticker map reads company_tickers.json", () => {
  const map = parseCikMap({ "0": { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." }, "1": { cik_str: "x", ticker: "BAD" } });
  assert.equal(map.get("AAPL"), 320193);
  assert.equal(map.has("BAD"), false);
});
