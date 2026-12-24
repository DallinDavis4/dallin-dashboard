import assert from "node:assert/strict";
import test from "node:test";
import { feedTimeMs, mergeNewsLeads, moversAsOf, needsAlphaVantageNews, newestNewsMs, sentimentTone, sourceLabel } from "./news-leads";

test("sentiment labels collapse to bullish, bearish, or neutral", () => {
  assert.equal(sentimentTone("Somewhat-Bullish"), "bullish");
  assert.equal(sentimentTone("Bearish"), "bearish");
  assert.equal(sentimentTone("Neutral"), "neutral");
  assert.equal(sentimentTone(null), null);
});

test("Alpha Vantage compact timestamps sort with ISO news times", () => {
  assert.ok(feedTimeMs("20261224T153000") > feedTimeMs("2026-12-24T14:00:00.000Z"));
});

test("News and Leads keeps movers first and drops duplicate headlines", () => {
  const items = mergeNewsLeads({
    movers: {
      topGainers: [{ ticker: "NVDA", price: 140, changeAmount: 4, changePercent: 3.1 }],
      topLosers: [{ ticker: "INTC", price: 20, changeAmount: -1, changePercent: -4.2 }],
      mostActivelyTraded: [{ ticker: "TSLA", price: 250, changeAmount: 1, changePercent: 0.4 }],
    },
    alpacaNews: [
      {
        id: "1",
        headline: "Chip stocks rally",
        summary: "Nvidia led the tape.",
        source: "Benzinga",
        url: "https://example.com/a",
        symbols: ["NVDA"],
        created_at: "2026-12-24T16:00:00.000Z",
        holding: true,
      },
    ],
    avNews: [
      {
        title: "Chip stocks rally",
        url: "https://example.com/b",
        source: "Reuters",
        timePublished: "2026-12-24T15:00:00",
        overallSentimentLabel: "Bullish",
      },
      {
        title: "Fed holds rates",
        url: "https://example.com/c",
        source: "AP",
        timePublished: "2026-12-24T17:00:00",
        overallSentimentLabel: "Neutral",
      },
    ],
  });

  assert.equal(items[0]?.kind, "lead");
  assert.equal(items[0]?.symbols[0], "NVDA");
  assert.equal(items.filter((item) => item.kind === "lead").length, 3);
  const headlines = items.filter((item) => item.kind === "news").map((item) => item.headline);
  assert.deepEqual(headlines, ["Fed holds rates", "Chip stocks rally"]);
  assert.equal(items.find((item) => item.headline === "Chip stocks rally")?.source, "alpaca");
  assert.equal(items.find((item) => item.headline === "Fed holds rates")?.sentiment, "neutral");
});

test("newestNewsMs ignores lead rows and finds the latest headline", () => {
  const items = mergeNewsLeads({
    movers: { topGainers: [{ ticker: "AAPL", price: 1, changeAmount: 0, changePercent: 1 }] },
    alpacaNews: [
      { id: "1", headline: "Older", url: null, created_at: "2026-12-24T10:00:00Z" },
      { id: "2", headline: "Newer", url: null, created_at: "2026-12-24T12:30:00Z" },
    ],
  });
  assert.equal(newestNewsMs(items), Date.parse("2026-12-24T12:30:00Z"));
  assert.equal(newestNewsMs([]), 0);
});

test("Alpha Vantage news is only a fallback when Alpaca has no headlines", () => {
  assert.equal(needsAlphaVantageNews(0), true);
  assert.equal(needsAlphaVantageNews(12), false);
});

test("moversAsOf reads Alpha Vantage's last_updated", () => {
  assert.equal(moversAsOf("2026-12-23 16:15:59 US/Eastern"), "Dec 23, 4:15 PM ET");
  assert.equal(moversAsOf("2026-12-23 09:05:00"), "Dec 23, 9:05 AM");
  assert.equal(moversAsOf("2026-12-23 00:10:00 US/Eastern"), "Dec 23, 12:10 AM ET");
  assert.equal(moversAsOf(null), null);
  assert.equal(moversAsOf("yesterday"), null);
});

test("feed headlines merge with Alpaca, drop duplicates, and carry their publisher", () => {
  const items = mergeNewsLeads({
    alpacaNews: [{ id: "1", headline: "Fed holds rates steady", url: null, source: "Benzinga", created_at: "2026-12-24T15:00:00Z" }],
    feedNews: [
      { id: "mw-1", headline: "Fed Holds Rates Steady!", summary: null, url: "https://example.com/mw", publisher: "MarketWatch", time: "2026-12-24T15:05:00Z" },
      { id: "cnbc-1", headline: "Oil slips before the holiday", summary: "Thin trading.", url: "https://example.com/c", publisher: "CNBC", time: "2026-12-24T16:00:00Z" },
    ],
  });
  assert.deepEqual(
    items.map((item) => item.headline),
    ["Oil slips before the holiday", "Fed holds rates steady"],
  );
  const cnbc = items[0]!;
  assert.equal(cnbc.source, "feed");
  assert.equal(sourceLabel(cnbc), "CNBC");
  assert.equal(sourceLabel(items[1]!), "Alpaca");
});
