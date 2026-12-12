"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { allowedEmail, hasSupabase } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { sent?: boolean; error?: string };

export async function sendMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!hasSupabase) redirect("/");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const allowed = allowedEmail();

  // Same answer either way, so the form doesn't reveal which email is allowed.
  if (!allowed || email !== allowed) {
    return { sent: true };
  }

  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: true },
  });
  if (error) return { error: "Could not send the link. Try again in a minute." };
  return { sent: true };
}
