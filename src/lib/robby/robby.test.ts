import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { approveIdea, canApprove, rejectIdea, reportResult } from "./decide";
import { tradingDayClose, etParts } from "./expiry";
import { callHeadline } from "./format";
import { equityTicket, withBrokerResult } from "./equity-order";
import { orderPlacementAllowed } from "./order-guard";
import { portfolioContext, robbyInstructions } from "./prompt";
import { parseIdeaInput } from "./schema";
import { bearerToken, originAllowed, tokenMatches } from "./token";
import type { RobbyIdea } from "./types";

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

const buyBody = {
  ticker: "vti",
  account: "mcp" as const,
  call: "buy" as const,
  side: "buy" as const,
  amount_usd: 500,
  order_type: "market" as const,
  thesis: "Broad fund, inside the target mix.",
  risks: "Market drawdown.",
  reference_price: 320,
};

test("bearer comparison matches equal tokens and rejects everything else", () => {
  const secret = "robby-token-with-enough-length";
  assert.equal(tokenMatches(secret, secret), true);
  assert.equal(tokenMatches(`${secret}x`, secret), false);
  assert.equal(tokenMatches("short", "a-much-longer-expected-token"), false);
  assert.equal(tokenMatches(null, secret), false);
  assert.equal(tokenMatches(secret, ""), false);
  assert.equal(tokenMatches(secret, undefined), false);
  assert.equal(bearerToken("Bearer abc.def"), "abc.def");
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken(null), null);
});

test("writes must come from the same origin", () => {
  assert.equal(originAllowed("https://dallin-dashboard.vercel.app", "dallin-dashboard.vercel.app"), true);
  assert.equal(originAllowed("https://evil.example", "dallin-dashboard.vercel.app"), false);
  assert.equal(originAllowed(null, "dallin-dashboard.vercel.app"), false);
  assert.equal(originAllowed("not a url", "dallin-dashboard.vercel.app"), false);
});

test("idea schema accepts a market buy and rejects orders the rules forbid", () => {
  const ok = parseIdeaInput(buyBody, NOW);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.ticker, "VTI");
    assert.equal(ok.value.expires_at, "2026-12-11T21:00:00.000Z");
  }

  assert.equal(parseIdeaInput({ ...buyBody, status: "executed" }, NOW).ok, false);
  assert.equal(parseIdeaInput({ ...buyBody, reference_price: 3.5 }, NOW).ok, false);
  assert.equal(parseIdeaInput({ ...buyBody, order_type: "limit" }, NOW).ok, false);
  assert.equal(parseIdeaInput({ ...buyBody, order_type: "market", limit_price: 10 }, NOW).ok, false);
  assert.equal(parseIdeaInput({ ticker: "VTI", account: "mcp", call: "wait", side: "buy", thesis: "Not yet." }, NOW).ok, false);
  assert.equal(
    parseIdeaInput(
      {
        ...buyBody,
        options: {
          structure: "short_call",
          expiration: "2026-12-18",
          strike: 300,
          contracts: 1,
          premium_usd: 200,
          max_loss_usd: 200,
          breakeven: 302,
        },
      },
      NOW,
    ).ok,
    false,
  );

  const mismatched = parseIdeaInput(
    {
      ...buyBody,
      amount_usd: 250,
      options: {
        structure: "long_call",
        expiration: "2026-12-18",
        strike: 300,
        contracts: 1,
        premium_usd: 200,
        max_loss_usd: 250,
        breakeven: 302,
      },
    },
    NOW,
  );
  assert.equal(mismatched.ok, false);

  const later = parseIdeaInput({ ...buyBody, expires_at: "2026-12-18T21:00:00.000Z" }, NOW);
  assert.equal(later.ok, false);

  const advice = parseIdeaInput({ ...buyBody, account: "individual" }, NOW);
  assert.equal(advice.ok, true);
});

test("defined-risk option ideas require max loss to equal the premium", () => {
  const parsed = parseIdeaInput(
    {
      ...buyBody,
      amount_usd: 200,
      options: {
        structure: "long_put",
        expiration: "2026-12-18",
        strike: 300,
        contracts: 1,
        premium_usd: 200,
        max_loss_usd: 200,
        breakeven: 298,
      },
    },
    NOW,
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.value.options?.structure, "long_put");
});

test("trading-day close is 16:00 New York, rolling to the next weekday", () => {
  const fridayAfternoon = tradingDayClose(new Date("2026-12-11T20:00:00.000Z"));
  assert.equal(fridayAfternoon.toISOString(), "2026-12-11T21:00:00.000Z");

  const fridayEvening = tradingDayClose(new Date("2026-12-11T22:00:00.000Z"));
  assert.equal(fridayEvening.toISOString(), "2026-12-14T21:00:00.000Z");

  const summer = tradingDayClose(new Date("2026-07-15T15:00:00.000Z"));
  const parts = etParts(summer);
  assert.equal(parts.hour, 16);
  assert.equal(parts.minute, 0);
  assert.ok(parts.weekday !== "Sat" && parts.weekday !== "Sun");
  assert.ok(summer.getTime() > new Date("2026-07-15T15:00:00.000Z").getTime());
});

test("approval records the exact order and refuses advice-only or mismatched confirms", () => {
  const mcp = idea();
  assert.equal(canApprove(mcp, NOW), true);
  assert.equal(callHeadline(mcp), "Call: Buy — put $500.00 into VTI");

  const echo = {
    ticker: "VTI",
    account: "alpaca_paper" as const,
    call: "buy" as const,
    side: "buy" as const,
    amount_usd: 500,
    order_type: "market" as const,
    limit_price: null,
    options: null,
    thesis: mcp.thesis,
    risks: mcp.risks,
    qty: null,
    notional: 500,
    occ_symbol: null,
    contracts: null,
    time_in_force: "day" as const,
  };
  const approved = approveIdea(mcp, echo, "dallin@example.com", NOW);
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.idea.status, "approved");
    assert.equal(approved.idea.approved_by, "dallin@example.com");
    assert.equal(approved.idea.approval?.amount_usd, 500);
    assert.equal(approved.idea.approval?.order_type, "market");
  }

  const wrong = approveIdea(mcp, { ...echo, amount_usd: 50 }, "dallin@example.com", NOW);
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.equal(wrong.error, "order_mismatch");

  const individual = idea({ account: "individual" });
  assert.equal(canApprove(individual, NOW), false);
  const advice = approveIdea(individual, { ...echo, account: "individual" }, "dallin@example.com", NOW);
  assert.equal(advice.ok, false);
  if (!advice.ok) assert.equal(advice.error, "advice_only");

  const rejected = rejectIdea(individual, "dallin@example.com", NOW);
  assert.equal(rejected.ok, true);
  if (rejected.ok) assert.equal(rejected.idea.status, "rejected");

  const expired = approveIdea(idea({ expires_at: "2026-12-11T19:00:00.000Z" }), echo, "dallin@example.com", NOW);
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.error, "expired");
});

test("only an approved idea can be marked executed or failed", () => {
  const pending = reportResult(idea(), { status: "executed", fill_price: 321.5 }, NOW);
  assert.equal(pending.ok, false);
  if (!pending.ok) assert.equal(pending.error, "not_approved");

  const approved = idea({
    status: "approved",
    approved_by: "dallin@example.com",
    approved_at: NOW.toISOString(),
  });
  const filled = reportResult(approved, { status: "executed", fill_price: 321.5 }, NOW);
  assert.equal(filled.ok, true);
  if (filled.ok) assert.equal(filled.idea.fill_price, 321.5);

  const failed = reportResult(approved, { status: "failed", reason: "buying power" }, NOW);
  assert.equal(failed.ok, true);
  if (failed.ok) assert.equal(failed.idea.failure_reason, "buying power");
});

test("chat instructions keep the standing rules and do not invent a book", () => {
  const text = robbyInstructions(portfolioContext([], null));
  assert.match(text, /Never claim a trade was placed/);
  assert.match(text, /50% broad stock funds/);
  assert.match(text, /no penny stocks/i);
  assert.match(text, /long calls and long puts/);
  assert.match(text, /No portfolio snapshot/);
  assert.match(text, /Individual \(····7167\) are advice only/);
  assert.match(text, /Feb 19, 2027/);
});

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await filesUnder(full)));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("robby routes require a session or the bearer token, and never import a broker", async () => {
  const root = path.resolve("src");
  const routes = (await filesUnder(path.join(root, "app/api/robby"))).filter((file) => file.endsWith(`${path.sep}route.ts`));
  assert.ok(routes.length >= 8);
  for (const file of routes) {
    const text = await readFile(file, "utf8");
    assert.match(text, /assertRobby|requireOwnerRead|requireOwnerWrite|robbyAlpacaMarketGet/, path.relative(root, file));
  }

  const marketRoute = await readFile(path.join(root, "lib/robby/alpaca-market-route.ts"), "utf8");
  assert.match(marketRoute, /assertRobby/);

  const surface = [
    ...(await filesUnder(path.join(root, "lib/robby"))),
    ...(await filesUnder(path.join(root, "app/api/robby"))),
    path.join(root, "components/trading/RobbyPanel.tsx"),
    path.join(root, "components/trading/RobbyChat.tsx"),
  ].filter((file) => !file.endsWith(".test.ts"));
  for (const file of surface) {
    const text = await readFile(file, "utf8");
    assert.equal(/submitOrder|trading-client/i.test(text), false, path.relative(root, file));
    if (file.endsWith(`${path.sep}broker.ts`)) continue;
    assert.equal(/\bplaceOrder\b|\bcancelOrder\b/.test(text), false, path.relative(root, file));
  }
});

test("only an MCP equity ticket can be sent, and demo mode cannot place it", () => {
  const market = equityTicket(idea());
  assert.deepEqual(market, { symbol: "VTI", side: "buy", type: "market", qty: null, notional: 500, limit_price: null });
  const limit = equityTicket(idea({ order_type: "limit", limit_price: 250, amount_usd: 500 }));
  assert.equal(limit?.type, "limit");
  assert.equal(limit?.qty, 2);
  assert.equal(limit?.notional, null);
  assert.equal(equityTicket(idea({ call: "trim", side: "trim" }))?.side, "sell");
  assert.equal(equityTicket(idea({ instrument: "crypto", ticker: "BTC" })), null);
  assert.equal(equityTicket(idea({ instrument: "option", options: {
    structure: "long_put",
    expiration: "2026-12-18",
    strike: 300,
    contracts: 1,
    premium_usd: 200,
    max_loss_usd: 200,
    breakeven: 298,
  } })), null);
  assert.equal(equityTicket(idea({ account: "mcp" })), null);
  assert.equal(equityTicket(idea({ account: "individual" })), null);

  const signedIn = { demoMode: false, hasSupabase: true, email: "dallin@example.com" };
  assert.equal(orderPlacementAllowed(signedIn), true);
  assert.equal(orderPlacementAllowed({ ...signedIn, demoMode: true }), false);
  assert.equal(orderPlacementAllowed({ ...signedIn, hasSupabase: false }), false);
  assert.equal(orderPlacementAllowed({ ...signedIn, email: null }), false);

  const filled = withBrokerResult(idea({ status: "approved", approved_by: "dallin@example.com", approved_at: NOW.toISOString() }), {
    id: "order-1",
    status: "filled",
    filled_avg_price: 319.4,
  }, NOW);
  assert.equal(filled.status, "executed");
  assert.equal(filled.fill_price, 319.4);
  assert.equal(filled.alpaca_order_id, "order-1");
  const rejected = withBrokerResult(idea({ status: "approved" }), { id: "order-2", status: "rejected", filled_avg_price: null }, NOW);
  assert.equal(rejected.status, "failed");
  assert.match(rejected.failure_reason ?? "", /rejected/);
});

test("crypto and option ideas are advice even on the MCP account", () => {
  const crypto = approveIdea(idea({ account: "mcp", instrument: "crypto", ticker: "BTC" }), {
    ticker: "BTC",
    account: "mcp",
    call: "buy",
    side: "buy",
    amount_usd: 500,
    order_type: "market",
    limit_price: null,
    options: null,
    thesis: idea().thesis,
    risks: idea().risks,
    qty: null,
    notional: 500,
    occ_symbol: null,
    contracts: null,
    time_in_force: "day",
  }, "dallin@example.com", NOW);
  assert.equal(crypto.ok, false);
  if (!crypto.ok) assert.equal(crypto.error, "advice_only");
  assert.equal(canApprove(idea({ account: "mcp", instrument: "crypto", ticker: "BTC" }), NOW), false);
  assert.equal(parseIdeaInput({ ...buyBody, account: "mcp", ticker: "BTC" }, NOW).ok, true);
  const parsed = parseIdeaInput({ ...buyBody, account: "mcp", ticker: "BTC" }, NOW);
  if (parsed.ok) assert.equal(parsed.value.instrument, "crypto");
});
