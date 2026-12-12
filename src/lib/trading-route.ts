import "server-only";
import { NextResponse } from "next/server";
import { AlpacaError } from "@/lib/alpaca";
import { NotAllowedError, requireOwner } from "@/lib/snapshot";

/** Owner only, and for writes: same-origin JSON only (a second guard on top of SameSite cookies). */
export async function guard(req: Request, write: boolean): Promise<NextResponse | null> {
  try {
    await requireOwner();
  } catch (e) {
    if (e instanceof NotAllowedError) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    throw e;
  }
  if (write) {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let originHost = "";
    try {
      originHost = origin ? new URL(origin).host : "";
    } catch {
      // malformed origin: refused below
    }
    if (!originHost || !host || originHost !== host) return NextResponse.json({ error: "bad origin" }, { status: 403 });
    if (!req.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "JSON only" }, { status: 415 });
  }
  return null;
}

export function failure(e: unknown, where: string) {
  if (e instanceof AlpacaError) {
    const status = e.status === 503 ? 503 : e.status === 413 ? 413 : e.status >= 500 || e.status === 401 || e.status === 403 ? 502 : 400;
    return NextResponse.json({ error: e.message }, { status });
  }
  console.error(`[trading/${where}]`, e);
  return NextResponse.json({ error: "internal error" }, { status: 500 });
}

export async function readJson(req: Request): Promise<unknown> {
  const raw = await req.text();
  if (raw.length > 4096) throw new AlpacaError("Request too large", 413);
  try {
    return JSON.parse(raw);
  } catch {
    throw new AlpacaError("Invalid JSON", 400);
  }
}
