import { connection } from "next/server";
import { resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { withAlpacaSlot } from "@/lib/alpaca";
import { cancelAutonomousOrder } from "@/lib/robby/autonomous-exec";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Cancel one Alpaca paper order. Live trading is refused. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    assertRobby(req);
    const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), undefined);
    if (!picked.ok) throw new RobbyError(picked.error, 400);
    const { id } = await ctx.params;
    return robbyJson(await withAlpacaSlot(picked.slot, () => cancelAutonomousOrder(id)));
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
