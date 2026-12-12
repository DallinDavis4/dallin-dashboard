"use client";

import { useActionState } from "react";
import { sendMagicLink, verifyCode, type LoginState } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, {});
  const [codeState, codeAction, codePending] = useActionState<LoginState, FormData>(verifyCode, state);
  if (state.sent) {
    return (
      <div className="mt-6 flex flex-col gap-3">
        <p className="font-mono text-sm text-green">If that address is cleared for access, a link is on its way.</p>
        <form action={codeAction} className="flex flex-col gap-3">
          <input type="hidden" name="email" value={state.email ?? ""} />
          <label htmlFor="code" className="label">
            Or type the six-digit code from the email
          </label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoComplete="one-time-code"
            className="rounded-sm border border-edge bg-black/30 px-3 py-2 font-mono text-lg tracking-[0.4em] text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40"
          />
          {codeState.error && <p className="text-sm text-red">{codeState.error}</p>}
          <button
            type="submit"
            disabled={codePending}
            className="mt-2 rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2 font-display text-[11px] tracking-[0.25em] text-cyan transition-colors hover:bg-cyan/20 disabled:opacity-50"
          >
            {codePending ? "VERIFYING…" : "SIGN IN WITH CODE"}
          </button>
        </form>
      </div>
    );
  }
  return (
    <form action={action} className="mt-6 flex flex-col gap-3">
      <label htmlFor="email" className="label">
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        className="rounded-sm border border-edge bg-black/30 px-3 py-2 font-mono text-sm text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40"
      />
      {state.error && <p className="text-sm text-red">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="mt-2 rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2 font-display text-[11px] tracking-[0.25em] text-cyan transition-colors hover:bg-cyan/20 disabled:opacity-50"
      >
        {pending ? "TRANSMITTING…" : "SEND LINK"}
      </button>
    </form>
  );
}
