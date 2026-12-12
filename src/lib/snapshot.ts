import "server-only";
import { allowedEmail, assertConfigured, hasSupabase } from "@/lib/env";
import { memoryStore } from "@/lib/store/memory";
import { snapshotFrom } from "@/lib/store/supabase";
import { createClient } from "@/lib/supabase/server";
import type { Snapshot } from "@/lib/types";

export class NotAllowedError extends Error {}

/**
 * Snapshot for the signed-in owner. In Supabase mode it reads with the user's
 * own session, so row level security applies on top of the email check.
 */
export async function ownerSnapshot(): Promise<{ snapshot: Snapshot; email: string | null }> {
  assertConfigured();
  if (!hasSupabase) return { snapshot: await memoryStore.getSnapshot({ metricsLimit: 500 }), email: null };

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email?.toLowerCase() ?? null;
  if (!email || email !== allowedEmail()) throw new NotAllowedError();
  const snapshot = await snapshotFrom(supabase as never, { metricsLimit: 500 });
  return { snapshot, email };
}
