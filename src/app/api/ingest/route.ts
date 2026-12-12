import { NextResponse } from "next/server";
import * as actions from "@/lib/agents/actions";
import { authenticateAgent, bearerFrom, ForbiddenError } from "@/lib/agents/auth";
import { ingestBody } from "@/lib/agents/schemas";


const MAX_BODY_BYTES = 16 * 1024;

/**
 * Plain HTTP door for bots that can't speak MCP (e.g. Grok bots).
 *
 *   POST /api/ingest
 *   Authorization: Bearer <agent token>
 *   { "type": "activity", "title": "...", "body": "...", "card_key": "..." }
 *
 * type is one of activity | card | metric | status. If type is left out, activity is assumed.
 */
export async function POST(req: Request) {
  const agent = await authenticateAgent(bearerFrom(req));
  if (!agent) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="dashboard"' } },
    );
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "body too large" }, { status: 413 });

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "body must be JSON" }, { status: 400 });
  }
  if (json && typeof json === "object" && !("type" in json)) {
    json = { ...json, type: "activity" };
  }

  const parsed = ingestBody.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid body", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    const { type, ...input } = parsed.data;
    let result: unknown;
    switch (type) {
      case "activity":
        result = await actions.postActivity(agent, input as Parameters<typeof actions.postActivity>[1]);
        break;
      case "card":
        result = await actions.upsertCard(agent, input as Parameters<typeof actions.upsertCard>[1]);
        break;
      case "metric":
        result = await actions.recordMetric(agent, input as Parameters<typeof actions.recordMetric>[1]);
        break;
      case "status":
        result = await actions.setAgentStatus(agent, input as Parameters<typeof actions.setAgentStatus>[1]);
        break;
    }
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error("[ingest]", e);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}
