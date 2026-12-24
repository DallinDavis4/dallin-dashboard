import assert from "node:assert/strict";
import test from "node:test";
import {
  actionWord,
  actionedBy,
  formatExpiry,
  groupPaperIdeas,
  ideaTimestamp,
  optionHeadline,
  paperIdeaCountSummary,
  paperIdeaCounts,
  paperIdeaGroup,
  priceLine,
  relativeTime,
  sizeLine,
  statusBadge,
} from "./idea-display";
import type { OptionsStructure, RobbyIdea, SpreadLeg } from "./types";

const NOW = new Date("2026-12-11T20:00:00.000Z");

function idea(overrides: Partial<RobbyIdea> = {}): RobbyIdea {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    client_key: null,
    source: "robby",
    ticker: "VTI",
    account: "alpaca_paper",
    call: "buy",
    side: "buy",
    amount_usd: 500,
    order_type: "market",
    limit_price: null,
    thesis: "Broad fund, inside the target mix.",
    risks: "Market drawdown.",
    options: null,
    reference_price: 320,
    expires_at: new Date("2026-12-11T21:00:00.000Z").toISOString(),
    instrument: "equity",
    occ_symbol: null,
    contracts: null,
    order_qty: null,
    status: "pending",
    approval: null,
    approved_by: null,
    approved_at: null,
    rejected_by: null,
    rejected_at: null,
    executed_at: null,
    fill_price: null,
    failure_reason: null,
    reported_at: null,
    alpaca_order_id: null,
    alpaca_status: null,
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
    ...overrides,
  };
}

function spreadLeg(partial: Partial<SpreadLeg> & Pick<SpreadLeg, "strike" | "right" | "side">): SpreadLeg {
  return {
    symbol: "AAPL270219C00155000",
    ratio_qty: 1,
    position_intent: partial.side === "buy" ? "buy_to_open" : "sell_to_open",
    expiration: "2027-02-19",
    ...partial,
  };
}

test("pending ideas stay separate from orders Robby already placed", () => {
  assert.equal(paperIdeaGroup(idea()), "ideas");
  assert.equal(paperIdeaGroup(idea({ status: "approved", source: "auto" })), "working");
  assert.equal(paperIdeaGroup(idea({ status: "approved", approved_by: "dallin@example.com" })), "working");
  assert.equal(paperIdeaGroup(idea({ status: "executed" })), "filled");
  assert.equal(paperIdeaGroup(idea({ status: "rejected" })), "closed");
  assert.equal(paperIdeaGroup(idea({ status: "failed" })), "closed");
  assert.equal(paperIdeaGroup(idea({ status: "expired" })), "closed");
});

test("groups and compact counts", () => {
  const ideas = [
    idea({ id: "1", status: "pending" }),
    idea({ id: "2", status: "pending" }),
    idea({ id: "3", status: "approved", source: "auto" }),
    idea({ id: "4", status: "executed", fill_price: 321.5 }),
    idea({ id: "5", status: "rejected" }),
  ];
  const groups = groupPaperIdeas(ideas);
  assert.equal(groups.ideas.length, 2);
  assert.equal(groups.working.length, 1);
  assert.equal(groups.filled.length, 1);
  assert.equal(groups.closed.length, 1);
  assert.deepEqual(paperIdeaCounts(ideas), { ideas: 2, working: 1, filled: 1, closed: 1 });
  assert.equal(paperIdeaCountSummary(paperIdeaCounts(ideas)), "2 ideas · 1 working · 1 filled · 1 closed");
  assert.equal(paperIdeaCountSummary({ ideas: 1, working: 0, filled: 0, closed: 0 }), "1 idea");
});

test("badges and who actioned the trade", () => {
  assert.equal(statusBadge(idea()), "Idea");
  assert.equal(statusBadge(idea({ status: "approved" })), "Working");
  assert.equal(statusBadge(idea({ status: "executed" })), "Filled");
  assert.equal(actionedBy(idea()), null);
  assert.equal(actionedBy(idea({ status: "approved", source: "auto", approved_by: "robby" })), "Robby placed this");
  assert.equal(actionedBy(idea({ status: "executed", approved_by: "owner@example.com" })), "You approved this");
  assert.equal(actionedBy(idea({ status: "rejected" })), "You rejected this");
  assert.equal(actionWord("trim"), "Trim");
});

test("option headlines use the full expiration date", () => {
  assert.equal(formatExpiry("2027-02-19"), "Feb 19, 2027");
  const longCall: OptionsStructure = {
    structure: "long_call",
    expiration: "2027-02-19",
    strike: 155,
    contracts: 2,
    premium_usd: 250,
    max_loss_usd: 250,
    breakeven: 156.25,
  };
  assert.equal(optionHeadline(longCall), "Feb 19, 2027 $155 Long Call");

  const spread: OptionsStructure = {
    structure: "bull_call_spread",
    expiration: "2027-02-19",
    strike: 155,
    contracts: 1,
    premium_usd: 200,
    max_loss_usd: 200,
    breakeven: 157,
    kind: "spread_order",
    legs: [
      spreadLeg({ strike: 155, right: "call", side: "buy", symbol: "AAPL270219C00155000" }),
      spreadLeg({ strike: 160, right: "call", side: "sell", symbol: "AAPL270219C00160000" }),
    ],
  };
  assert.equal(optionHeadline(spread), "Feb 19, 2027 $155/$160 Bull Call Spread");
});

test("size, price, and relative time stay readable", () => {
  assert.equal(sizeLine(idea()), "$500.00");
  assert.equal(
    sizeLine(idea({ instrument: "option", contracts: 2, amount_usd: 250, options: { structure: "long_call", expiration: "2027-02-19", strike: 155, contracts: 2, premium_usd: 250, max_loss_usd: 250, breakeven: 156.25 } })),
    "2 contracts · $250.00",
  );
  assert.equal(priceLine(idea()), "Market order");
  assert.equal(priceLine(idea({ order_type: "limit", limit_price: 320.5 })), "Limit $320.50");
  assert.equal(priceLine(idea({ status: "executed", fill_price: 321.5 })), "Filled at $321.50");
  assert.equal(relativeTime(NOW.toISOString(), new Date(NOW.getTime() + 5_000)), "just now");
  assert.equal(relativeTime(NOW.toISOString(), new Date(NOW.getTime() + 120_000)), "2m ago");
  assert.equal(ideaTimestamp(idea({ status: "executed", executed_at: "2026-12-11T21:00:00.000Z" })), "2026-12-11T21:00:00.000Z");
});
