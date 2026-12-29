import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseDeskAccount, parseSleeveMix, parseWatchlist, resolveDeskAccount } from "./desk-schema";

const NOW = new Date("2026-12-29T20:00:00.000Z");

const entry = {
  ticker: "vti",
  sleeve_fit: "core",
  source: "s&p1500_screen",
  added_at: "2026-12-20",
  thesis: "Broad market core holding.",
  buy_trigger: "Pullback to the 50-day.",
  kill_signal: "Break of the 200-day.",
  status: "watching",
  last_reviewed: "2026-12-29",
};

describe("research watchlist payload", () => {
  it("accepts a replace-all list and uppercases the ticker", () => {
    const parsed = parseWatchlist({ entries: [entry] }, NOW);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.entries[0]?.ticker, "VTI");
    assert.equal(parsed.value.as_of, NOW.toISOString());
    assert.equal(parsed.value.entries[0]?.catalyst, null);
  });

  it("rejects a duplicate ticker and an unknown sleeve", () => {
    const dup = parseWatchlist({ entries: [entry, { ...entry, ticker: "VTI" }] }, NOW);
    assert.equal(dup.ok, false);
    const bad = parseWatchlist({ entries: [{ ...entry, sleeve_fit: "cash" }] }, NOW);
    assert.equal(bad.ok, false);
  });
});

describe("sleeve mix payload", () => {
  const sleeves = [
    { sleeve: "core", actual: 0.38, target: 0.4 },
    { sleeve: "unicorn", actual: 0.12, target: 0.15 },
    { sleeve: "options", actual: 0.22, target: 0.25 },
    { sleeve: "day", actual: 0.28, target: 0.2 },
  ];

  it("keeps payload targets and fills the as_of default", () => {
    const parsed = parseSleeveMix({ sleeves, note: "Holding extra cash after a stop." }, "1k", NOW);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.account, "1k");
    assert.equal(parsed.value.sleeves[0]?.target, 0.4);
    assert.equal(parsed.value.note, "Holding extra cash after a stop.");
  });

  it("rejects a percent instead of a fraction and a missing sleeve", () => {
    const pct = parseSleeveMix({ sleeves: sleeves.map((row) => ({ ...row, actual: 40, target: 40 })) }, "100k", NOW);
    assert.equal(pct.ok, false);
    const missing = parseSleeveMix({ sleeves: sleeves.slice(0, 3) }, "100k", NOW);
    assert.equal(missing.ok, false);
  });

  it("maps ledger ids onto the paper slots", () => {
    assert.deepEqual(parseDeskAccount("alpaca_paper_1k"), { ok: true, slot: "1k" });
    assert.deepEqual(parseDeskAccount("100k"), { ok: true, slot: "100k" });
    assert.equal(parseDeskAccount("mcp").ok, false);
    assert.equal(resolveDeskAccount("1k", "alpaca_paper").ok, false);
    assert.deepEqual(resolveDeskAccount("1k", "alpaca_paper_1k"), { ok: true, slot: "1k" });
  });
});
