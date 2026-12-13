import { connection } from "next/server";
import { rejectOwned } from "@/lib/robby/service";
import { parseId, readJson, requireOwnerWrite, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Records a rejection. Does not send anything to a broker. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    const who = await requireOwnerWrite(req);
    await readJson(req, 2_000);
    const { id } = await ctx.params;
    const idea = await rejectOwned(parseId(id), who.actor);
    return robbyJson({ idea });
  } catch (error) {
    return robbyFailure(error);
  }
}
