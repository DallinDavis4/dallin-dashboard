import { connection, NextResponse } from "next/server";
import { postActivity, recordMetric, setAgentStatus, upsertCard } from "@/lib/agents/actions";
import { ingestBody } from "@/lib/agents/schemas";
import { NotAllowedError, requireOwner } from "@/lib/snapshot";
import type { AgentRecord } from "@/lib/types";

/**
 * Writes requested by the voice agent. They run from the owner's signed-in tab
 * (ElevenLabs client tools), so the owner session is the credential and no key
 * is stored at ElevenLabs. Changes are attributed to "jarvis".
 */
const JARVIS: AgentRecord = { id: "jarvis", name: "jarvis", can_write: ["cards", "activity", "metrics", "agents"], revoked_at: null };
function withoutType<T extends { type: string }>(d: T): Omit<T, "type"> {
  const { type, ...rest } = d;
  void type;
  return rest;
}

const MAX_BYTES = 16 * 1024;

export async function POST(req: Request) {
  await connection();
  try {
    await requireOwner();
  } catch (e) {
    if (e instanceof NotAllowedError) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    throw e;
  }

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = ingestBody.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  }

  try {
    const d = parsed.data;
    let result: unknown;
    switch (d.type) {
      case "card":
        result = await upsertCard(JARVIS, withoutType(d));
        break;
      case "activity":
        result = await postActivity(JARVIS, { ...withoutType(d), source: "jarvis" });
        break;
      case "metric":
        result = await recordMetric(JARVIS, withoutType(d));
        break;
      case "status":
        result = await setAgentStatus(JARVIS, withoutType(d));
        break;
    }
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    console.error("[voice/action]", e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
