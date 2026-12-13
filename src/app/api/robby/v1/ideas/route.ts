import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";
import { parseIdeaInput } from "@/lib/robby/schema";
import { createIdea, loadQueue } from "@/lib/robby/service";

/** Pending and approved items, after expiring anything past the trading-day close. */
export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    return robbyJson(await loadQueue());
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}

/** Create a trade idea, or update the pending idea with the same client_key. Placement is src/lib/robby/accounts.ts, enforced by parseIdeaInput. */
export async function POST(req: Request) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const parsed = parseIdeaInput(await readJson(req, 16_000));
    if (!parsed.ok) throw new RobbyError(parsed.error, 400, parsed.issues);
    const idea = await createIdea(parsed.value, "robby");
    return robbyJson({ idea }, 201);
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
