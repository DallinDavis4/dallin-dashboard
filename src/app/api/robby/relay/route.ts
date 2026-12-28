import { connection } from "next/server";
import { generateText, isStepCount } from "ai";
import { z } from "zod";
import { RobbyError } from "@/lib/robby/errors";
import { modelHistory } from "@/lib/robby/history";
import { proposeIdeaTool } from "@/lib/robby/chat-tools";
import { readJson, requireOwnerWrite, robbyFailure, robbyJson } from "@/lib/robby/http";
import { gatewayConfigured, portfolioContext, robbyInstructions, robbyModel } from "@/lib/robby/prompt";
import { formatIssues } from "@/lib/robby/schema";
import { addChat, listChat, loadState } from "@/lib/robby/service";

export const maxDuration = 60;

const relaySchema = z.object({ message: z.string().trim().min(1).max(4000) });

/**
 * Voice relay: Jarvis passes Dallin's spoken message to Robby and gets the reply back to read aloud.
 * Both lines are saved to the same chat shown on the trading page. Same limits as typed chat:
 * Robby may only save a pending idea, never approve one or place a trade.
 */
export async function POST(req: Request) {
  await connection();
  try {
    const who = await requireOwnerWrite(req);
    if (!gatewayConfigured()) throw new RobbyError("AI Gateway is not configured, so Robby can't answer yet.", 503);
    const parsed = relaySchema.safeParse(await readJson(req, 8_000));
    if (!parsed.success) throw new RobbyError(formatIssues(parsed.error), 400, parsed.error.issues);
    let model: string;
    try {
      model = robbyModel();
    } catch (error) {
      throw new RobbyError(error instanceof Error ? error.message : "bad model", 500);
    }

    await addChat(who.key, { id: crypto.randomUUID(), role: "user", body: parsed.data.message, kind: "chat", account: null, created_at: new Date().toISOString() });
    const [history, state] = await Promise.all([listChat(who.key), loadState()]);

    const result = await generateText({
      model,
      instructions: robbyInstructions(portfolioContext(state.ideas, state.snapshot)),
      messages: modelHistory(history),
      maxOutputTokens: 1500,
      stopWhen: isStepCount(4),
      tools: { proposeIdea: proposeIdeaTool },
    });
    const usedTool = result.steps.some((step) => step.toolCalls.length > 0);
    const reply = (result.text.trim() || (usedTool ? "I added that as a pending idea. No trade has been placed." : "")).slice(0, 8000);
    if (!reply) throw new RobbyError("Robby had no answer. Try again.", 502);
    await addChat(who.key, { id: crypto.randomUUID(), role: "assistant", body: reply, kind: "chat", account: null, created_at: new Date().toISOString() });
    return robbyJson({ reply });
  } catch (error) {
    return robbyFailure(error);
  }
}
