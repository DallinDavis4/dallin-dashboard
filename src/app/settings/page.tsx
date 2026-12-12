import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PRESETS } from "@/lib/agent-presets";
import { NotAllowedError, requireOwner } from "@/lib/snapshot";
import { PasswordPanel } from "./PasswordPanel";
import { TokenPanel } from "./TokenPanel";

async function Gate() {
  await connection();
  try {
    await requireOwner();
  } catch (e) {
    if (e instanceof NotAllowedError) redirect("/login");
    throw e;
  }
  const presets = Object.entries(PRESETS).map(([name, p]) => ({ name, label: p.label, can_write: p.can_write, note: p.note }));
  return (
    <div className="space-y-8">
      <PasswordPanel />
      <TokenPanel presets={presets} />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-[max(1.25rem,env(safe-area-inset-top))_1.25rem_2.5rem]">
      <Link href="/" className="label hover:text-ink">← Mission control</Link>
      <h1 className="font-display text-lg tracking-[0.3em] text-ink">AGENT TOKENS</h1>
      <p className="text-sm text-ink-dim">
        Each token lets one agent write to the dashboard. It is shown once; only a fingerprint is stored. Issuing a new token
        for an agent stops its old one from working.
      </p>
      <Suspense fallback={<p className="label animate-pulse">Checking clearance…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
