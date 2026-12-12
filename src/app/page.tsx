import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { isDemoMode } from "@/lib/env";
import { NotAllowedError, ownerSnapshot } from "@/lib/snapshot";

async function load() {
  try {
    return await ownerSnapshot();
  } catch (e) {
    if (e instanceof NotAllowedError) redirect("/login");
    throw e;
  }
}

async function LiveDashboard() {
  await connection();
  const { snapshot } = await load();
  return <Dashboard initial={snapshot} mode={isDemoMode ? "demo" : "supabase"} />;
}

function Booting() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <span className="label animate-pulse">Establishing link…</span>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<Booting />}>
      <LiveDashboard />
    </Suspense>
  );
}
