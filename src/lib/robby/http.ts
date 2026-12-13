import "server-only";
import { NextResponse } from "next/server";
import { NotAllowedError, ownerIdentity } from "@/lib/snapshot";
import { RobbyError } from "./errors";
import { bearerToken, originAllowed, tokenMatches, userKey } from "./token";

export interface Owner {
  email: string | null;
  userId: string | null;
  key: string;
  actor: string;
}

async function owner(): Promise<Owner> {
  try {
    const identity = await ownerIdentity();
    return { ...identity, key: userKey(identity), actor: identity.email ?? "demo" };
  } catch (error) {
    if (error instanceof NotAllowedError) throw new RobbyError("unauthorized", 401);
    throw error;
  }
}

export async function requireOwnerRead(): Promise<Owner> {
  return owner();
}

/** Cookie session plus a same-origin check, so a foreign site cannot approve an idea with the owner's browser. */
export async function requireOwnerWrite(req: Request): Promise<Owner> {
  const who = await owner();
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!originAllowed(req.headers.get("origin"), host)) throw new RobbyError("bad origin", 403);
  if (!req.headers.get("content-type")?.includes("application/json")) throw new RobbyError("JSON only", 415);
  return who;
}

/** Bearer token from ROBBY_API_TOKEN. Missing or wrong tokens fail closed. */
export function assertRobby(req: Request): void {
  const presented = bearerToken(req.headers.get("authorization"));
  if (!tokenMatches(presented, process.env.ROBBY_API_TOKEN)) {
    throw new RobbyError("unauthorized", 401);
  }
}

export function requireJson(req: Request): void {
  if (!req.headers.get("content-type")?.includes("application/json")) throw new RobbyError("JSON only", 415);
}

export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const raw = await req.text();
  if (raw.length > maxBytes) throw new RobbyError("body too large", 413);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new RobbyError("body must be JSON", 400);
  }
}

export function robbyFailure(error: unknown, opts?: { bearer?: boolean }): NextResponse {
  if (error instanceof RobbyError) {
    const headers: Record<string, string> = { "cache-control": "no-store" };
    if (error.status === 401 && opts?.bearer) headers["WWW-Authenticate"] = 'Bearer realm="robby"';
    const body = error.issues === undefined ? { error: error.message } : { error: error.message, issues: error.issues };
    return NextResponse.json(body, { status: error.status, headers });
  }
  console.error("[robby]", error instanceof Error ? error.message : "error");
  return NextResponse.json({ error: "internal error" }, { status: 500, headers: { "cache-control": "no-store" } });
}

export function robbyJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseId(id: string): string {
  if (!UUID.test(id)) throw new RobbyError("Idea not found", 404);
  return id;
}
