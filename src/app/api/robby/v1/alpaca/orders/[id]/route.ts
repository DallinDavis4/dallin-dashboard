import { connection } from "next/server";
import { cancelAutonomousOrder } from "@/lib/robby/autonomous-exec";
import { assertRobby, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Cancel one Alpaca paper order. Live trading is refused. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    assertRobby(req);
    const { id } = await ctx.params;
    return robbyJson(await cancelAutonomousOrder(id));
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
