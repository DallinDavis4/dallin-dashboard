import { connection } from "next/server";
import { parseOrderBody } from "@/lib/robby/autonomous";
import { submitAutonomousOrder } from "@/lib/robby/autonomous-exec";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Place one Alpaca paper order without a confirm tap. Live trading is refused. */
export async function POST(req: Request) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const parsed = parseOrderBody(await readJson(req, 16_000));
    if (!parsed.ok) throw new RobbyError(parsed.error, 400);
    const result = await submitAutonomousOrder(parsed.value);
    return robbyJson(result, result.replay ? 200 : 201);
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
