import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, serviceRoleKey } from "@/lib/env";

let admin: ReturnType<typeof createClient> | null = null;

/**
 * Service-role client. Bypasses RLS, so it is only ever used inside the
 * agent endpoints after the agent's token and permissions are checked.
 */
export function supabaseAdmin() {
  if (!admin) {
    admin = createClient(SUPABASE_URL, serviceRoleKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}
