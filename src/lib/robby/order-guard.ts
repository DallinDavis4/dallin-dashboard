/**
 * Order placement requires a real signed-in owner on a configured dashboard.
 * Demo mode, including a production process started with ALLOW_DEMO_BUILD, has no session
 * and must not reach Alpaca.
 */
export function orderPlacementAllowed(env: { demoMode: boolean; hasSupabase: boolean; email: string | null }): boolean {
  if (env.demoMode) return false;
  if (!env.hasSupabase) return false;
  if (!env.email) return false;
  return true;
}
