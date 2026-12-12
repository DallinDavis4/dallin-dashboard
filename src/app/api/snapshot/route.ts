import { connection, NextResponse } from "next/server";
import { NotAllowedError, ownerSnapshot } from "@/lib/snapshot";


/** Used by the page to resync after a dropped realtime connection. Session-authenticated, not for agents. */
export async function GET() {
  await connection();
  try {
    const { snapshot } = await ownerSnapshot();
    return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof NotAllowedError) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    console.error("[snapshot]", e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
