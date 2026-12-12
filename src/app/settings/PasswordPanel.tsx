"use client";

import { LockKeyhole } from "lucide-react";
import { useState, useTransition } from "react";
import { setOwnerPassword, type PasswordResult } from "./actions";

const input =
  "w-full rounded-sm border border-edge bg-black/30 px-3 py-2 font-mono text-sm text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40";

export function PasswordPanel() {
  const [result, setResult] = useState<PasswordResult | null>(null);
  const [pending, start] = useTransition();

  const submit = (form: FormData) => {
    const pw = String(form.get("password") ?? "");
    if (pw !== String(form.get("confirm") ?? "")) {
      setResult({ ok: false, error: "The two passwords don't match." });
      return;
    }
    start(async () => setResult(await setOwnerPassword(pw)));
  };

  return (
    <form action={submit} className="glass hud space-y-3 px-4 py-4">
      <div className="label">Phone app password</div>
      <p className="text-sm text-ink-dim">
        For signing in on the Home Screen app, where email links open in Safari instead. At least 12 characters. Setting it again
        replaces the old one.
      </p>
      <input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" placeholder="New password" className={input} />
      <input name="confirm" type="password" required minLength={12} maxLength={128} autoComplete="new-password" placeholder="Same again" className={input} />
      {result && (result.ok ? <p className="text-sm text-green">Password set. Use it on the phone app with your email.</p> : <p className="text-sm text-red">{result.error}</p>)}
      <button
        type="submit"
        disabled={pending}
        className="flex items-center gap-2 rounded border border-cyan/40 px-3 py-1.5 font-display text-[10px] tracking-[0.2em] text-cyan transition hover:bg-cyan/10 disabled:opacity-50"
      >
        <LockKeyhole className="size-3.5" aria-hidden /> {pending ? "SAVING…" : "SET PASSWORD"}
      </button>
    </form>
  );
}
