import assert from "node:assert/strict";
import test from "node:test";
import { feedTimeMs, filterNewsLeads, mergeNewsLeads, sentimentTone } from "./news-leads";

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

test("Headlines and SEC filings join the feed, tagged for holdings and the watchlist", () => {
  const items = mergeNewsLeads({
    holdings: ["NVDA"],
    watchlist: ["AVGO"],
    movers: { topGainers: [{ ticker: "AVGO", price: 300, changeAmount: 6, changePercent: 2 }] },
    marketNews: [
      { title: "Fed holds rates", url: "https://www.marketwatch.com/story/fed", summary: null, publishedAt: "2026-12-24T17:00:00.000Z", publisher: "MarketWatch" },
    ],
    secFilings: [
      {
        ticker: "nvda",
        form: "8-K",
        label: "Current report (material event)",
        filedAt: "2026-12-24T18:00:00.000Z",
        url: "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000099/nvda-8k.htm",
        accession: "0001045810-26-000099",
        description: null,
      },
    ],
  });
  const mover = items.find((i) => i.kind === "lead");
  assert.equal(mover?.watchlist, true);
  const filing = items.find((i) => i.kind === "filing");
  assert.equal(filing?.headline, "NVDA filed 8-K: Current report (material event)");
  assert.equal(filing?.holding, true);
  assert.equal(filterNewsLeads(items, "filings").length, 1);
  assert.equal(filterNewsLeads(items, "holdings").length, 1);
  assert.equal(filterNewsLeads(items, "watchlist").length, 1);
  assert.equal(filterNewsLeads(items, "bullish").length, 1);
  assert.equal(filterNewsLeads(items, "all").length, 3);
});
