import { connection } from "next/server";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { withAlpacaSlot } from "@/lib/alpaca";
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
    const raw = await readJson(req, 16_000);
    const bodyAccount = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { account?: unknown }).account : undefined;
    const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), bodyAccount);
    if (!picked.ok) throw new RobbyError(picked.error, 400);
    const parsed = parseOrderBody(raw);
    if (!parsed.ok) throw new RobbyError(parsed.error, 400);
    const result = await withAlpacaSlot(picked.slot, () => submitAutonomousOrder(parsed.value));
    return robbyJson(result, result.replay ? 200 : 201);
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
