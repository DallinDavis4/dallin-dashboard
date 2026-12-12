/**
 * Two modes:
 * - supabase: NEXT_PUBLIC_SUPABASE_URL + keys are set. Real auth, Postgres, Realtime.
 * - demo: no Supabase keys, local development only. In-memory data, no sign-in,
 *   fixed dev agent tokens. Never allowed in production: the app fails closed there.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const hasSupabase = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const isProduction = process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_BUILD !== "1";

export const isDemoMode = !hasSupabase && !isProduction;

export function assertConfigured() {
  if (!hasSupabase && !isDemoMode) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
}

/** Server-only. */
export function serviceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return key;
}

/** Server-only. The one email allowed to sign in. */
export function allowedEmail(): string {
  return (process.env.ALLOWED_EMAIL ?? "").trim().toLowerCase();
}
