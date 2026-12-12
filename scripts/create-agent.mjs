#!/usr/bin/env node
// Creates one agent and prints its token once. The database keeps only a SHA-256 hash.
//
//   node --env-file=.env.local scripts/create-agent.mjs <name> [--write cards,activity,metrics,agents] [--rotate]
//
// Examples:
//   node --env-file=.env.local scripts/create-agent.mjs duet --write cards,activity,metrics,agents
//   node --env-file=.env.local scripts/create-agent.mjs grok-news --write activity,metrics,agents
//   node --env-file=.env.local scripts/create-agent.mjs voice            (read-only: get_snapshot only)
//   node --env-file=.env.local scripts/create-agent.mjs duet --rotate    (new token, old one stops working)
//   node --env-file=.env.local scripts/create-agent.mjs duet --revoke
import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const TABLES = ["cards", "activity", "metrics", "agents"];
const args = process.argv.slice(2);
const name = args[0];
if (!name || name.startsWith("-") || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)) {
  console.error("Usage: create-agent.mjs <name> [--write cards,activity,metrics,agents] [--rotate|--revoke]");
  process.exit(1);
}
const wi = args.indexOf("--write");
const canWrite = wi >= 0 ? (args[wi + 1] ?? "").split(",").map((s) => s.trim()).filter(Boolean) : [];
const bad = canWrite.filter((t) => !TABLES.includes(t));
if (bad.length) {
  console.error(`Unknown table(s): ${bad.join(", ")}. Allowed: ${TABLES.join(", ")}`);
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (run with --env-file=.env.local).");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

if (args.includes("--revoke")) {
  const { error } = await db.from("agents").update({ revoked_at: new Date().toISOString(), status: "down" }).eq("name", name);
  if (error) throw error;
  console.log(`Revoked ${name}.`);
  process.exit(0);
}

const token = `wd_${randomBytes(32).toString("base64url")}`;
const token_hash = createHash("sha256").update(token).digest("hex");

const existing = await db.from("agents").select("id").eq("name", name).maybeSingle();
if (existing.error) throw existing.error;
if (existing.data && !args.includes("--rotate")) {
  console.error(`Agent "${name}" already exists. Use --rotate to issue a new token.`);
  process.exit(1);
}

const row = existing.data
  ? { token_hash, revoked_at: null, ...(wi >= 0 ? { can_write: canWrite } : {}) }
  : { name, token_hash, can_write: canWrite };
const q = existing.data ? db.from("agents").update(row).eq("name", name) : db.from("agents").insert(row);
const { error } = await q;
if (error) throw error;

console.log(`\nAgent: ${name}`);
console.log(`Can write: ${canWrite.length ? canWrite.join(", ") : "(read-only: get_snapshot)"}`);
console.log(`\nToken (shown once, store it in the agent's secret settings):\n\n  ${token}\n`);
