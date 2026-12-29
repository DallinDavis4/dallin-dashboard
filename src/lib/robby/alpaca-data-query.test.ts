import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calendarSearch,
  corporateActionsSearch,
  optionBarsSearch,
  optionQuotesSearch,
  parseCalendarQuery,
  parseCorporateActionsQuery,
  parseOptionBarsQuery,
  parseOptionQuotesQuery,
  parseOptionSnapshotsQuery,
  parseStockBarsQuery,
  parseStockLatestQuery,
  stockBarsSearch,
  stockLatestSearch,
} from "./alpaca-data-query";

function url(path: string): URL {
  return new URL(path, "https://dashboard.example");
}

describe("alpaca stock bars query", () => {
  it("requires symbols and timeframe, and defaults feed to iex", () => {
    assert.deepEqual(parseStockBarsQuery(url("/bars")), { ok: false, error: "symbols is required" });
    assert.deepEqual(parseStockBarsQuery(url("/bars?symbols=AAPL")), { ok: false, error: "timeframe is required" });
    const parsed = parseStockBarsQuery(url("/bars?symbol=aapl, msft&timeframe=1Min&start=2020-01-01&end=2020-01-02T15:30:00Z"));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(parsed.value.symbols, ["AAPL", "MSFT"]);
    assert.equal(parsed.value.feed, "iex");
    assert.equal(parsed.value.limit, 1000);
    assert.equal(parsed.value.adjustment, "raw");
    assert.equal(
      stockBarsSearch(parsed.value),
      "symbols=AAPL%2CMSFT&timeframe=1Min&limit=1000&adjustment=raw&feed=iex&start=2020-01-01&end=2020-01-02T15%3A30%3A00Z",
    );
  });

  it("forwards sip, paging, adjustment, and caps limit at 10000", () => {
    const parsed = parseStockBarsQuery(
      url("/bars?symbols=SPY&timeframe=1Day&feed=sip&adjustment=split,dividend&limit=50000&page_token=abc&sort=desc&asof=2026-12-01"),
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.feed, "sip");
    assert.equal(parsed.value.limit, 10_000);
    assert.equal(parsed.value.adjustment, "split,dividend");
    assert.equal(parsed.value.page_token, "abc");
    assert.match(stockBarsSearch(parsed.value), /page_token=abc/);
    assert.match(stockBarsSearch(parsed.value), /feed=sip/);
  });

  it("rejects bad symbols, timeframes, feeds, dates, and adjustments", () => {
    assert.equal(parseStockBarsQuery(url("/bars?symbols=AAPL270116C00200000&timeframe=1Day")).ok, false);
    assert.equal(parseStockBarsQuery(url("/bars?symbols=AAPL&timeframe=2Min")).ok, false);
    assert.equal(parseStockBarsQuery(url("/bars?symbols=AAPL&timeframe=1Day&feed=boats")).ok, false);
    assert.equal(parseStockBarsQuery(url("/bars?symbols=AAPL&timeframe=1Day&start=12-24-2026")).ok, false);
    assert.equal(parseStockBarsQuery(url("/bars?symbols=AAPL&timeframe=1Day&adjustment=raw,split")).ok, false);
    assert.equal(parseStockBarsQuery(url("/bars?symbols=AAPL&timeframe=1Day&limit=0")).ok, false);
  });
});

describe("alpaca stock latest query", () => {
  it("defaults feed to iex and accepts delayed_sip", () => {
    const parsed = parseStockLatestQuery(url("/quotes?symbols=AAPL,BRK.B"));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.feed, "iex");
    assert.equal(stockLatestSearch(parsed.value), "symbols=AAPL%2CBRK.B&feed=iex");

    const delayed = parseStockLatestQuery(url("/quotes?symbols=SPY&feed=delayed_sip"));
    assert.equal(delayed.ok, true);
    if (delayed.ok) assert.equal(delayed.value.feed, "delayed_sip");
  });
});

describe("alpaca option market-data query", () => {
  it("parses OCC bars and latest quotes", () => {
    const bars = parseOptionBarsQuery(
      url("/options/bars?symbols=aapl270116c00200000&timeframe=15Min&start=2024-02-01&page_token=tok"),
    );
    assert.equal(bars.ok, true);
    if (!bars.ok) return;
    assert.deepEqual(bars.value.symbols, ["AAPL270116C00200000"]);
    assert.equal(
      optionBarsSearch(bars.value),
      "symbols=AAPL270116C00200000&timeframe=15Min&limit=1000&start=2024-02-01&page_token=tok",
    );

    const quotes = parseOptionQuotesQuery(url("/options/quotes?symbols=AAPL270116C00200000,AAPL270116P00200000"));
    assert.equal(quotes.ok, true);
    if (!quotes.ok) return;
    assert.equal(quotes.value.feed, "indicative");
    assert.equal(
      optionQuotesSearch(quotes.value),
      "symbols=AAPL270116C00200000%2CAAPL270116P00200000&feed=indicative",
    );
    assert.equal(parseOptionQuotesQuery(url("/options/quotes?symbols=AAPL270116C00200000&feed=opra")).ok, true);
    assert.equal(parseOptionBarsQuery(url("/options/bars?symbols=AAPL&timeframe=1Day")).ok, false);
  });

  it("reuses chain snapshot filters and defaults to indicative", () => {
    const parsed = parseOptionSnapshotsQuery(url("/options/snapshots?symbol=NVDA&expiration_date_gte=2026-12-01&type=call"));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.symbol, "NVDA");
    assert.equal(parsed.value.feed, "indicative");
    assert.equal(parsed.value.type, "call");
  });
});

describe("alpaca corporate actions and calendar query", () => {
  it("parses optional corporate-action filters", () => {
    const parsed = parseCorporateActionsQuery(
      url("/corporate-actions?symbols=AAPL&types=forward_split,cash_dividend&start=2024-01-01&end=2024-12-31&limit=50"),
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(
      corporateActionsSearch(parsed.value),
      "limit=50&symbols=AAPL&types=forward_split%2Ccash_dividend&start=2024-01-01&end=2024-12-31",
    );
    assert.equal(parseCorporateActionsQuery(url("/corporate-actions?types=split")).ok, false);
  });

  it("accepts an optional calendar range", () => {
    const parsed = parseCalendarQuery(url("/calendar?start=2026-01-01&end=2026-12-31"));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(calendarSearch(parsed.value), "start=2026-01-01&end=2026-12-31");
    assert.deepEqual(parseCalendarQuery(url("/calendar")), { ok: true, value: { start: undefined, end: undefined } });
    assert.equal(parseCalendarQuery(url("/calendar?start=2026-02-31")).ok, false);
  });
});
