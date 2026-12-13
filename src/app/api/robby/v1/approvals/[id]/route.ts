import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, parseId, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";
import { formatIssues, resultBodySchema } from "@/lib/robby/schema";
import { reportOwned } from "@/lib/robby/service";

/**
 * Robby reports the result of an approval he already placed in his own process.
 * The id is the trade idea id. This route only stores executed (with fill) or failed (with a reason).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const { id } = await ctx.params;
    const parsed = resultBodySchema.safeParse(await readJson(req, 8_000));
    if (!parsed.success) throw new RobbyError(formatIssues(parsed.error), 400, parsed.error.issues);
    const idea = await reportOwned(parseId(id), parsed.data);
    return robbyJson({ idea });
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
