import assert from "node:assert/strict";
import test from "node:test";
import { feedTimeMs, mergeNewsLeads, sentimentTone } from "./news-leads";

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
