import assert from "node:assert/strict";
import test from "node:test";
import { alpacaOnRobinhoodReason, ideaOnTab, TAB_FOR_ACCOUNT, tabForAccount, tabForIdea } from "./accounts";
import { parseIdeaInput } from "./schema";

const NOW = new Date("2026-12-11T20:00:00.000Z");

const robinhood = {
  ticker: "VTI",
  account: "mcp" as const,
  call: "buy" as const,
  side: "buy" as const,
  amount_usd: 500,
  order_type: "market" as const,
  thesis: "Broad fund, inside the target mix.",
  risks: "Market drawdown.",
  reference_price: 320,
};

test("account map sends alpaca_paper to the Alpaca tab and mcp and individual to Robinhood", () => {
  assert.equal(TAB_FOR_ACCOUNT.alpaca_paper, "alpaca");
  assert.equal(TAB_FOR_ACCOUNT.mcp, "robinhood");
  assert.equal(TAB_FOR_ACCOUNT.individual, "robinhood");
  assert.equal(tabForAccount("alpaca_paper"), "alpaca");
  assert.equal(tabForAccount("mcp"), "robinhood");
  assert.equal(tabForAccount("individual"), "robinhood");
  assert.equal(ideaOnTab({ account: "alpaca_paper", ticker: "VTI", thesis: "Broad fund." }, "robinhood"), false);
  assert.equal(ideaOnTab({ account: "alpaca_paper", ticker: "VTI", thesis: "Broad fund." }, "alpaca"), true);
  assert.equal(ideaOnTab({ account: "individual", ticker: "VTI", thesis: "Broad fund." }, "robinhood"), true);
});

test("POST and PATCH reject Alpaca-related ideas on mcp or individual", () => {
  const occ = parseIdeaInput({ ...robinhood, occ_symbol: "CSCO270416C00110000" }, NOW);
  assert.equal(occ.ok, false);
  if (!occ.ok) assert.match(occ.error, /Use account alpaca_paper/);

  const pair = parseIdeaInput({ ...robinhood, account: "individual", ticker: "BTC/USD" }, NOW);
  assert.equal(pair.ok, false);
  if (!pair.ok) assert.match(pair.error, /crypto pair/);
  if (!pair.ok) assert.match(pair.error, /Use account alpaca_paper/);

  const thesis = parseIdeaInput({ ...robinhood, thesis: "This is a paper trade on Alpaca." }, NOW);
  assert.equal(thesis.ok, false);
  if (!thesis.ok) assert.match(thesis.error, /paper or Alpaca/);

  const risks = parseIdeaInput({ ...robinhood, risks: "Only if Alpaca accepts it." }, NOW);
  assert.equal(risks.ok, false);
  if (!risks.ok) assert.match(risks.error, /Use account alpaca_paper/);

  const plain = parseIdeaInput(robinhood, NOW);
  assert.equal(plain.ok, true);
  const coin = parseIdeaInput({ ...robinhood, ticker: "BTC" }, NOW);
  assert.equal(coin.ok, true);

  const paper = parseIdeaInput({ ...robinhood, account: "alpaca_paper", ticker: "BTC/USD", thesis: "Paper crypto buy.", occ_symbol: null }, NOW);
  assert.equal(paper.ok, true);
});

test("the Robinhood tab never keeps an alpaca_paper row or an Alpaca signal", () => {
  const paper = { account: "alpaca_paper" as const, ticker: "CSCO", thesis: "Hold.", occ_symbol: "CSCO270416C00110000" };
  const stray = { account: "mcp" as const, ticker: "BTC/USD", thesis: "Advice.", risks: "paper sleeve" };
  const advice = { account: "individual" as const, ticker: "VTI", thesis: "Hold the fund." };
  assert.equal(tabForIdea(paper), "alpaca");
  assert.equal(tabForIdea(stray), "alpaca");
  assert.equal(tabForIdea(advice), "robinhood");
  assert.equal(ideaOnTab(paper, "robinhood"), false);
  assert.equal(ideaOnTab(stray, "robinhood"), false);
  assert.equal(ideaOnTab(advice, "alpaca"), false);
  assert.match(alpacaOnRobinhoodReason(stray) ?? "", /Use account alpaca_paper/);
  assert.equal(alpacaOnRobinhoodReason(paper), null);
});
