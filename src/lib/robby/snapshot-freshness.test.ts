import assert from "node:assert/strict";
import test from "node:test";
import { snapshotFreshness } from "./format";

test("a snapshot from today is fresh and says when", () => {
  const out = snapshotFreshness("2026-12-30T15:00:00Z", new Date("2026-12-30T17:00:00Z"));
  assert.ok(out);
  assert.equal(out.stale, false);
  assert.match(out.label, /^As of Dec 30, 10:00/);
});

test("a snapshot from Dec 13 is stale on Dec 30", () => {
  const out = snapshotFreshness("2026-12-13T06:52:11Z", new Date("2026-12-30T17:00:00Z"));
  assert.ok(out);
  assert.equal(out.stale, true);
  assert.match(out.label, /Dec 13/);
});

test("no or bad date gives nothing", () => {
  assert.equal(snapshotFreshness(null, new Date()), null);
  assert.equal(snapshotFreshness("not a date", new Date()), null);
});
