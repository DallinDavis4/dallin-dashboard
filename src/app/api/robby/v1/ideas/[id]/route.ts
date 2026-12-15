import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, parseId, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";
import { parseIdeaInput } from "@/lib/robby/schema";
import { updateIdea } from "@/lib/robby/service";

/** Replace the terms of a pending idea. Approved ideas are frozen. Placement is src/lib/robby/accounts.ts, enforced by parseIdeaInput. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const { id } = await ctx.params;
    const parsed = parseIdeaInput(await readJson(req, 16_000));
    if (!parsed.ok) throw new RobbyError(parsed.error, 400, parsed.issues);
    const idea = await updateIdea(parseId(id), parsed.value);
    return robbyJson({ idea });
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
