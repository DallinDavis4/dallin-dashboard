import { connection } from "next/server";
import { orderEchoSchema, formatIssues } from "@/lib/robby/schema";
import { approveOwned } from "@/lib/robby/service";
import { RobbyError } from "@/lib/robby/errors";
import { parseId, readJson, requireOwnerWrite, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Confirm tap for an MCP equity idea. This is the only Robby route that can place an Alpaca order. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    const who = await requireOwnerWrite(req);
    const { id } = await ctx.params;
    const echo = orderEchoSchema.safeParse(await readJson(req, 16_000));
    if (!echo.success) throw new RobbyError(formatIssues(echo.error), 400, echo.error.issues);
    const idea = await approveOwned(parseId(id), echo.data, who.actor, who.email);
    return robbyJson({ idea });
  } catch (error) {
    return robbyFailure(error);
  }
}
