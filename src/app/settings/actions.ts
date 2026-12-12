"use server";

import { createHash, randomBytes } from "node:crypto";
import { hasSupabase } from "@/lib/env";
import { NotAllowedError, requireOwner } from "@/lib/snapshot";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { PRESETS } from "@/lib/agent-presets";
import { createClient } from "@/lib/supabase/server";

export type TokenResult = { ok: true; name: string; token: string; note: string } | { ok: false; error: string };

/** Creates the agent or rotates its token. The token is shown once; only its hash is stored. */
export async function issueAgentToken(name: string): Promise<TokenResult> {
  try {
    await requireOwner();
  } catch (e) {
    if (e instanceof NotAllowedError) return { ok: false, error: "Not signed in." };
    throw e;
  }
  const preset = PRESETS[name];
  if (!preset) return { ok: false, error: "Unknown agent." };
  if (!hasSupabase) return { ok: false, error: "Tokens need the Supabase database (not available in demo mode)." };

  const token = `wd_${randomBytes(32).toString("base64url")}`;
  const token_hash = createHash("sha256").update(token).digest("hex");
  const db = supabaseAdmin();
  const { data: existing, error: findErr } = await db.from("agents").select("id").eq("name", name).maybeSingle();
  if (findErr) return { ok: false, error: "Database error." };
  const { error } = existing
    ? await db.from("agents").update({ token_hash, can_write: preset.can_write, revoked_at: null } as never).eq("name", name)
    : await db.from("agents").insert({ name, token_hash, can_write: preset.can_write } as never);
  if (error) return { ok: false, error: "Database error." };
  return { ok: true, name, token, note: preset.note };
}

export type PasswordResult = { ok: true } | { ok: false; error: string };

/** Sets the owner's password for email + password sign-in (used by the Home Screen app). */
export async function setOwnerPassword(password: string): Promise<PasswordResult> {
  try {
    await requireOwner();
  } catch (e) {
    if (e instanceof NotAllowedError) return { ok: false, error: "Not signed in." };
    throw e;
  }
  if (!hasSupabase) return { ok: false, error: "Passwords need Supabase (not available in demo mode)." };
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    return { ok: false, error: "Use 12 to 128 characters." };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
