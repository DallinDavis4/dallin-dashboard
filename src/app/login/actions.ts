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
  if (error) return { error: "Could not send the link. Try again in a minute." };
  return { sent: true, email };
}

/** Signs in with the six-digit code from the email (for the Home Screen app, where links open elsewhere). */
export async function verifyCode(prev: LoginState, form: FormData): Promise<LoginState> {
  if (!hasSupabase) redirect("/");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  const allowed = allowedEmail();
  const fail: LoginState = { sent: true, email: prev.email ?? email, error: "That code didn't work. Check it and try again." };

  if (!allowed || email !== allowed || !/^\d{6}$/.test(token)) return fail;

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) return fail;

  const { data } = await supabase.auth.getUser();
  if (data.user?.email?.toLowerCase() !== allowed) {
    await supabase.auth.signOut();
    return fail;
  }
  redirect("/");
}
