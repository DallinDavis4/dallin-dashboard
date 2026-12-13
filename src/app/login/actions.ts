"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { allowedEmail, hasSupabase } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { sent?: boolean; email?: string; error?: string };

export async function sendMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!hasSupabase) redirect("/");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const allowed = allowedEmail();

  // Same answer either way, so the form doesn't reveal which email is allowed.
  if (!allowed || email !== allowed) {
    return { sent: true, email };
  }

  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: true },
  });
  if (error) {
    // Supabase's built-in mailer sends only a few sign-in emails an hour.
    if (error.status === 429 || error.code === "over_email_send_rate_limit") {
      return { email, error: "Too many sign-in emails for now: Supabase sends only a couple an hour. Use your password, or try again in about an hour." };
    }
    return { email, error: "Could not send the link. Try again in a minute." };
  }
  return { sent: true, email };
}

/** Email + password sign-in, for the Home Screen app where email links open in Safari instead. */
export async function signInWithPassword(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!hasSupabase) redirect("/");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const allowed = allowedEmail();
  const fail: LoginState = { email, error: "That email and password didn't work." };

  if (!allowed || email !== allowed || password.length < 12 || password.length > 128) return fail;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return fail;

  const { data } = await supabase.auth.getUser();
  if (data.user?.email?.toLowerCase() !== allowed) {
    await supabase.auth.signOut();
    return fail;
  }
  redirect("/");
}
