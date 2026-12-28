import assert from "node:assert/strict";
import test from "node:test";
import { externalMessageSchema } from "./schema";
import {
  isGeneralChatLine,
  normalizeMessageAccount,
  notesForTab,
  weeklyForTab,
} from "./message-target";
import type { ChatLine } from "./types";

function line(overrides: Partial<ChatLine> = {}): ChatLine {
  return {
    id: "msg-1",
    role: "assistant",
    body: "Close recap.",
    created_at: "2026-12-28T21:55:00.000Z",
    kind: "chat",
    account: null,
    ...overrides,
  };
}

test("message schema accepts text-only posts and account targets", () => {
  const textOnly = externalMessageSchema.safeParse({ text: "The VTI idea is pending." });
  assert.equal(textOnly.success, true);
  if (textOnly.success) assert.equal(textOnly.data.account, undefined);

  for (const account of ["alpaca_paper", "alpaca_paper_1k", "mcp", "individual"] as const) {
    const parsed = externalMessageSchema.safeParse({ text: "Close recap.", account });
    assert.equal(parsed.success, true, account);
    if (parsed.success) assert.equal(parsed.data.account, account);
  }

  const slot = externalMessageSchema.safeParse({ text: "Close recap.", account: "1k" });
  assert.equal(slot.success, true);
  if (slot.success) assert.equal(slot.data.account, "alpaca_paper_1k");

  assert.equal(externalMessageSchema.safeParse({ text: "Nope.", account: "alpaca_paper_2k" }).success, false);
  assert.equal(externalMessageSchema.safeParse({ text: "Nope.", desk: "alpaca" }).success, false);
});

test("account aliases stay on the matching ledger", () => {
  assert.equal(normalizeMessageAccount("100k"), "alpaca_paper");
  assert.equal(normalizeMessageAccount("1k"), "alpaca_paper_1k");
  assert.equal(normalizeMessageAccount("alpaca_paper"), "alpaca_paper");
  assert.equal(normalizeMessageAccount("unknown"), null);
});

test("Alpaca notes never land on the Robinhood tab", () => {
  const lines = [
    line({ id: "general", account: null, body: "General chat." }),
    line({ id: "rh", account: "mcp", body: "MCP advice." }),
    line({ id: "paper", account: "alpaca_paper", body: "Alpaca $100k close." }),
    line({ id: "paper-1k", account: "alpaca_paper_1k", body: "Alpaca $1k close." }),
  ];

  assert.deepEqual(
    notesForTab(lines, { lane: "advice" }).map((row) => row.id),
    ["rh"],
  );
  assert.deepEqual(
    notesForTab(lines, { lane: "paper", paperAccount: "alpaca_paper" }).map((row) => row.id),
    ["paper"],
  );
  assert.deepEqual(
    notesForTab(lines, { lane: "paper", paperAccount: "alpaca_paper_1k" }).map((row) => row.id),
    ["paper-1k"],
  );
  assert.equal(isGeneralChatLine(lines[0]), true);
  assert.equal(isGeneralChatLine(lines[2]), false);
});

test("weekly recaps stay on the matching tab", () => {
  const lines = [
    line({ id: "old", kind: "weekly_recap", account: null, body: "Week 1" }),
    line({ id: "k", kind: "weekly_recap", account: "alpaca_paper", body: "Week 2 $100k" }),
    line({ id: "k1", kind: "weekly_recap", account: "alpaca_paper_1k", body: "Week 2 $1k" }),
    line({ id: "rh", kind: "weekly_recap", account: "mcp", body: "Week 2 MCP" }),
  ];
  assert.equal(weeklyForTab(lines, { lane: "paper", paperAccount: "alpaca_paper" })?.id, "k");
  assert.equal(weeklyForTab(lines, { lane: "paper", paperAccount: "alpaca_paper_1k" })?.id, "k1");
  assert.equal(weeklyForTab(lines, { lane: "advice" })?.id, "rh");
});
