import { connection } from "next/server";
import {
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  tool,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { RobbyError } from "@/lib/robby/errors";
import { readJson, requireOwnerRead, requireOwnerWrite, robbyFailure, robbyJson } from "@/lib/robby/http";
import { gatewayConfigured, portfolioContext, PROPOSE_TOOL_DESCRIPTION, robbyInstructions, robbyModel } from "@/lib/robby/prompt";
import { formatIssues, ideaBodySchema, parseIdeaInput } from "@/lib/robby/schema";
import { addChat, createIdea, listChat, loadState } from "@/lib/robby/service";

export const maxDuration = 60;

const chatRequestSchema = z
  .object({
    message: z
      .object({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
        role: z.literal("user"),
        parts: z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()).min(1).max(40),
      })
      .passthrough(),
  })
  .passthrough();

function toUi(lines: { id: string; role: "user" | "assistant"; body: string }[]): UIMessage[] {
  return lines.map((line) => ({
    id: line.id,
    role: line.role,
    parts: [{ type: "text" as const, text: line.body }],
  }));
}

export async function GET() {
  await connection();
  try {
    const who = await requireOwnerRead();
    const lines = await listChat(who.key);
    return robbyJson({ messages: toUi(lines), gateway: gatewayConfigured() });
  } catch (error) {
    return robbyFailure(error);
  }
}

/**
 * Streams Robby's reply. The model may save a pending idea. It cannot approve one or reach a broker.
 * History is loaded from the database; the client only sends the new user message.
 */
export async function POST(req: Request) {
  await connection();
  try {
    const who = await requireOwnerWrite(req);
    if (!gatewayConfigured()) {
      throw new RobbyError(
        "AI Gateway is not configured. Set AI_GATEWAY_API_KEY locally, or deploy on Vercel so OIDC can authenticate.",
        503,
      );
    }
    const parsed = chatRequestSchema.safeParse(await readJson(req, 32_000));
    if (!parsed.success) throw new RobbyError(formatIssues(parsed.error), 400, parsed.error.issues);
    const message = parsed.data.message;
    if (message.parts.some((part) => part.type !== "text")) throw new RobbyError("message must be plain text", 400);
    const text = message.parts
      .map((part) => part.text ?? "")
      .join("\n")
      .trim();
    if (!text || text.length > 4000) throw new RobbyError("message must be 1 to 4000 characters", 400);

    let model: string;
    try {
      model = robbyModel();
    } catch (error) {
      throw new RobbyError(error instanceof Error ? error.message : "bad model", 500);
    }

    await addChat(who.key, { id: message.id, role: "user", body: text, created_at: new Date().toISOString() });
    const [history, state] = await Promise.all([listChat(who.key), loadState()]);

    const result = streamText({
      model,
      instructions: robbyInstructions(portfolioContext(state.ideas, state.snapshot)),
      messages: history.map((line) => ({ role: line.role, content: line.body })),
      maxOutputTokens: 1500,
      stopWhen: isStepCount(4),
      tools: {
        proposeIdea: tool({
          description: PROPOSE_TOOL_DESCRIPTION,
          inputSchema: ideaBodySchema.omit({ client_key: true }),
          execute: async (input) => {
            try {
              const idea = parseIdeaInput(input, new Date());
              if (!idea.ok) return { ok: false as const, error: idea.error };
              const saved = await createIdea(idea.value, "chat");
              return {
                ok: true as const,
                id: saved.id,
                status: saved.status,
                ticker: saved.ticker,
                account: saved.account,
                note: "Saved as pending. No trade has been placed.",
              };
            } catch (error) {
              const message = error instanceof RobbyError ? error.message : "could not save the idea";
              return { ok: false as const, error: message };
            }
          },
        }),
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        onEnd: async ({ messages }) => {
          try {
            const assistant = [...messages].reverse().find((item) => item.role === "assistant");
            if (!assistant) return;
            const textParts = assistant.parts.filter((part) => part.type === "text");
            const reply = textParts
              .map((part) => ("text" in part ? part.text : ""))
              .join("\n")
              .trim();
            const usedTool = assistant.parts.some((part) => part.type.startsWith("tool-"));
            const body = (reply || (usedTool ? "I added that as a pending idea. No trade has been placed." : "")).slice(0, 8000);
            if (!body) return;
            const id = /^[A-Za-z0-9_-]{1,80}$/.test(assistant.id) ? assistant.id : crypto.randomUUID();
            await addChat(who.key, { id, role: "assistant", body, created_at: new Date().toISOString() });
          } catch (error) {
            console.error("[robby] save reply", error instanceof Error ? error.message : "error");
          }
        },
      }),
    });
  } catch (error) {
    return robbyFailure(error);
  }
}
