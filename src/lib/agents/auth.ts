import "server-only";
import { createHash } from "node:crypto";
import { getStore } from "@/lib/store";
import type { AgentRecord, WritableTable } from "@/lib/types";

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Resolves a bearer token to an active agent, or null. Updates last_seen_at. */
export async function authenticateAgent(token: string | undefined | null): Promise<AgentRecord | null> {
  if (!token || token.length < 16 || token.length > 256) return null;
  const store = getStore();
  const agent = await store.findAgentByTokenHash(hashToken(token));
  if (!agent || agent.revoked_at) return null;
  // Fire and forget: a failed touch should never block the request.
  store.touchAgent(agent.id).catch(() => {});
  return agent;
}

export function bearerFrom(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1].trim() : null;
}

export class ForbiddenError extends Error {}

export function requireWrite(agent: AgentRecord, table: WritableTable) {
  if (!agent.can_write.includes(table)) {
    throw new ForbiddenError(`Agent "${agent.name}" may not write to ${table}.`);
  }
}
