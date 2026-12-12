"use client";

import { useActionState, useState } from "react";
import { sendMagicLink, signInWithPassword, type LoginState } from "./actions";

const input =
  "rounded-sm border border-edge bg-black/30 px-3 py-2 font-mono text-sm text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40";
const button =
  "mt-2 rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2 font-display text-[11px] tracking-[0.25em] text-cyan transition-colors hover:bg-cyan/20 disabled:opacity-50";

export function LoginForm() {
  const [mode, setMode] = useState<"link" | "password">("link");
  const [linkState, linkAction, linkPending] = useActionState<LoginState, FormData>(sendMagicLink, {});
  const [pwState, pwAction, pwPending] = useActionState<LoginState, FormData>(signInWithPassword, {});

  if (mode === "link" && linkState.sent) {
    return <p className="mt-6 font-mono text-sm text-green">If that address is cleared for access, a link is on its way.</p>;
  }

  const usePassword = mode === "password";
  const state = usePassword ? pwState : linkState;
  const pending = usePassword ? pwPending : linkPending;
  return (
    <form action={usePassword ? pwAction : linkAction} className="mt-6 flex flex-col gap-3">
      <label htmlFor="email" className="label">
        Email
      </label>
      <input id="email" name="email" type="email" required autoComplete="username" defaultValue={state.email} className={input} />
      {usePassword && (
        <>
          <label htmlFor="password" className="label">
            Password
          </label>
          <input id="password" name="password" type="password" required minLength={12} autoComplete="current-password" className={input} />
        </>
      )}
      {state.error && <p className="text-sm text-red">{state.error}</p>}
      <button type="submit" disabled={pending} className={button}>
        {usePassword ? (pending ? "VERIFYING…" : "SIGN IN") : pending ? "TRANSMITTING…" : "SEND LINK"}
      </button>
      <button type="button" onClick={() => setMode(usePassword ? "link" : "password")} className="label mt-1 self-center hover:text-ink">
        {usePassword ? "Email me a link instead" : "Use password"}
      </button>
    </form>
  );
}
