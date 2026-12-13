import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";
import { parseSnapshot } from "@/lib/robby/schema";
import { saveSnapshot } from "@/lib/robby/service";

/** Latest portfolio snapshot for the trading panel and for Robby's chat context. */
export async function POST(req: Request) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const parsed = parseSnapshot(await readJson(req, 256_000));
    if (!parsed.ok) throw new RobbyError(parsed.error, 400, parsed.issues);
    const snapshot = await saveSnapshot(parsed.value);
    return robbyJson({ snapshot }, 201);
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
