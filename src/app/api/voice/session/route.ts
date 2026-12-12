import { connection, NextResponse } from "next/server";
import { NotAllowedError, requireOwner } from "@/lib/snapshot";

/**
 * Hands the signed-in owner a short-lived ElevenLabs conversation token.
 * The agent is private, so without this token nobody can talk to it or spend credits.
 * The API key never leaves the server.
 */
export async function GET() {
  await connection();
  try {
    await requireOwner();
  } catch (e) {
    if (e instanceof NotAllowedError) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    throw e;
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  if (!apiKey || !agentId) {
    return NextResponse.json({ error: "Voice is not configured yet (ELEVENLABS_API_KEY / ELEVENLABS_AGENT_ID)." }, { status: 503 });
  }

  const res = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`, {
    headers: { "xi-api-key": apiKey },
    cache: "no-store",
  });
  if (!res.ok) {
    console.error("[voice/session] ElevenLabs token request failed", res.status, await res.text().catch(() => ""));
    return NextResponse.json({ error: `ElevenLabs refused the session (${res.status}).` }, { status: 502 });
  }
  const { token } = (await res.json()) as { token?: string };
  if (!token) return NextResponse.json({ error: "ElevenLabs returned no token." }, { status: 502 });
  return NextResponse.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
