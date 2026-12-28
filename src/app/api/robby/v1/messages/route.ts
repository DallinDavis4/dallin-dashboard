import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";
import { externalMessageSchema, formatIssues } from "@/lib/robby/schema";
import { addChat, ownerChatKey } from "@/lib/robby/service";

/** Post one chat line as Robby into the owner's thread. */
export async function POST(req: Request) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const parsed = externalMessageSchema.safeParse(await readJson(req, 16_000));
    if (!parsed.success) throw new RobbyError(formatIssues(parsed.error), 400, parsed.error.issues);
    const message = {
      id: crypto.randomUUID(),
      role: "assistant" as const,
      body: parsed.data.text,
      kind: parsed.data.kind ?? "chat",
      account: parsed.data.account ?? null,
      created_at: new Date().toISOString(),
    };
    await addChat(await ownerChatKey(), message);
    return robbyJson({ message }, 201);
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
