import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Starfield } from "@/components/dashboard/Starfield";
import { hasSupabase } from "@/lib/env";
import { LoginForm } from "./LoginForm";

async function LinkError({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return error ? <p className="mt-3 text-sm text-red">That link didn&apos;t work. Request a new one.</p> : null;
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!hasSupabase) redirect("/");
  return (
    <>
      <Starfield />
      <main className="relative z-10 grid min-h-dvh place-items-center p-6">
        <div className="glass hud w-full max-w-sm p-8">
          <div className="label">Authorization required</div>
          <h1 className="mt-2 font-display text-lg tracking-[0.3em] text-ink">MISSION CONTROL</h1>
          <p className="mt-3 text-sm text-ink-dim">Sign in with an emailed link, or with your password on the phone app.</p>
          <Suspense fallback={null}>
            <LinkError searchParams={searchParams} />
          </Suspense>
          <LoginForm />
        </div>
      </main>
    </>
  );
}
