import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALPACA_SLOTS,
  alpacaTradingHost,
  LIVE_HOST,
  missingAlpacaMessage,
  paperCapForSlot,
  PAPER_HOST,
  parseAlpacaSlot,
  resolveAlpacaSlot,
  robbyAccountForSlot,
  SLOT_LABEL,
  slotForRobbyAccount,
  withAccountQuery,
} from "../alpaca-accounts";
import { paperOrderCapUsd } from "../order-cap";

describe("alpaca paper accounts", () => {
  it("treats a missing account as the original $100k book", () => {
    assert.deepEqual(parseAlpacaSlot(undefined), { ok: true, slot: "100k" });
    assert.deepEqual(parseAlpacaSlot(""), { ok: true, slot: "100k" });
    assert.deepEqual(parseAlpacaSlot(null), { ok: true, slot: "100k" });
    assert.deepEqual(resolveAlpacaSlot(null, undefined), { ok: true, slot: "100k" });
  });

  it("offers only the $100k and $1k paper books", () => {
    assert.deepEqual([...ALPACA_SLOTS], ["100k", "1k"]);
    assert.deepEqual(SLOT_LABEL, { "100k": "$100k", "1k": "$1k" });
    assert.equal(Object.values(SLOT_LABEL).includes("$2k"), false);
  });

  it("accepts $100k and $1k and rejects anything else", () => {
    assert.deepEqual(parseAlpacaSlot("100k"), { ok: true, slot: "100k" });
    assert.deepEqual(parseAlpacaSlot("1k"), { ok: true, slot: "1k" });
    assert.equal(parseAlpacaSlot("2k").ok, false);
    assert.equal(parseAlpacaSlot("live").ok, false);
    assert.equal(parseAlpacaSlot("alpaca_paper").ok, false);
  });

  it("lets the query or the body choose the book, and refuses a mismatch", () => {
    assert.deepEqual(resolveAlpacaSlot("1k", undefined), { ok: true, slot: "1k" });
    assert.deepEqual(resolveAlpacaSlot(null, "1k"), { ok: true, slot: "1k" });
    assert.deepEqual(resolveAlpacaSlot("1k", "1k"), { ok: true, slot: "1k" });
    assert.deepEqual(resolveAlpacaSlot("100k", "100k"), { ok: true, slot: "100k" });
    const mixed = resolveAlpacaSlot("100k", "1k");
    assert.equal(mixed.ok, false);
    assert.equal(resolveAlpacaSlot("2k", undefined).ok, false);
  });

  it("keeps the $100k paper cap and gives the $1k book its own default", () => {
    assert.equal(paperCapForSlot("100k", undefined, paperOrderCapUsd), 5000);
    assert.equal(paperCapForSlot("100k", "2500", paperOrderCapUsd), 2500);
    assert.equal(paperCapForSlot("1k", undefined, paperOrderCapUsd), 250);
    assert.equal(paperCapForSlot("1k", "0", paperOrderCapUsd), 250);
    assert.equal(paperCapForSlot("1k", "125", paperOrderCapUsd), 125);
  });

  it("sends $1k to the paper host even when the $100k book is live", () => {
    assert.equal(alpacaTradingHost("100k", { alpacaEnv: "paper" }), PAPER_HOST);
    assert.equal(alpacaTradingHost("100k", { alpacaEnv: "live" }), LIVE_HOST);
    assert.equal(alpacaTradingHost("1k", { alpacaEnv: "live" }), PAPER_HOST);
    assert.equal(alpacaTradingHost("1k", { alpacaEnv: "LIVE" }), PAPER_HOST);
    assert.equal(alpacaTradingHost("1k", { testUrl: "http://127.0.0.1:9/" }), "http://127.0.0.1:9");
  });

  it("maps each slot onto its own idea ledger and leaves the default URL alone", () => {
    assert.equal(robbyAccountForSlot("100k"), "alpaca_paper");
    assert.equal(robbyAccountForSlot("1k"), "alpaca_paper_1k");
    assert.equal(slotForRobbyAccount("alpaca_paper_1k"), "1k");
    assert.equal(slotForRobbyAccount("alpaca_paper"), "100k");
    assert.equal(slotForRobbyAccount("alpaca_paper_2k"), null);
    assert.equal(slotForRobbyAccount("mcp"), null);
    assert.equal(withAccountQuery("/api/trading", "100k"), "/api/trading");
    assert.equal(withAccountQuery("/api/trading/history?range=1D", "1k"), "/api/trading/history?range=1D&account=1k");
    assert.match(missingAlpacaMessage("1k"), /ALPACA_PAPER_1K_API_KEY_ID/);
    assert.match(missingAlpacaMessage("100k"), /ALPACA_API_KEY_ID/);
  });
});
