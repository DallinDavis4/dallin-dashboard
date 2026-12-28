import { connection } from "next/server";
import {
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { RobbyError } from "@/lib/robby/errors";
import { readJson, requireOwnerRead, requireOwnerWrite, robbyFailure, robbyJson } from "@/lib/robby/http";
import { chatErrorMessage, modelHistory } from "@/lib/robby/history";
import { loadAlpacaChatContext } from "@/lib/robby/chat-book";
import { parseChatDesk } from "@/lib/robby/chat-context";
import { marketLookupTools, proposeIdeaToolFor, webSearchTool } from "@/lib/robby/chat-tools";
import { gatewayConfigured, portfolioContext, robbyInstructions, robbyModel } from "@/lib/robby/prompt";
import { formatIssues } from "@/lib/robby/schema";
import { addChat, listChat, loadState } from "@/lib/robby/service";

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
    desk: z.enum(["advice", "alpaca"]).optional(),
    account: z.enum(["100k", "1k"]).optional(),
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
 * Streams Robby's reply. The model may save a pending idea, look up read-only market data, or search the live web.
 * Those feeds are leads to cross-check. Chat cannot approve an idea or reach a broker.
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
    const desk = parseChatDesk(parsed.data);
    if (!desk.ok) throw new RobbyError(desk.error, 400);

    let model: string;
    try {
      model = robbyModel();
    } catch (error) {
      throw new RobbyError(error instanceof Error ? error.message : "bad model", 500);
    }

    await addChat(who.key, { id: message.id, role: "user", body: text, kind: "chat", account: null, created_at: new Date().toISOString() });
    const [history, state] = await Promise.all([listChat(who.key), loadState()]);
    const context =
      desk.value.desk === "alpaca" ? await loadAlpacaChatContext(desk.value, state.ideas) : portfolioContext(state.ideas, state.snapshot);

    const result = streamText({
      model,
      instructions: robbyInstructions(context, desk.value, { marketLookups: true }),
      messages: modelHistory(history),
      maxOutputTokens: 1500,
      stopWhen: isStepCount(10),
      tools: {
        proposeIdea: proposeIdeaToolFor(desk.value),
        webSearch: webSearchTool(),
        ...marketLookupTools(),
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        onError: chatErrorMessage,
        onEnd: async ({ messages }) => {
          try {
            const assistant = [...messages].reverse().find((item) => item.role === "assistant");
            if (!assistant) return;
            const textParts = assistant.parts.filter((part) => part.type === "text");
            const reply = textParts
              .map((part) => ("text" in part ? part.text : ""))
              .join("\n")
              .trim();
            const usedPropose = assistant.parts.some((part) => part.type === "tool-proposeIdea");
            const usedLookup = assistant.parts.some(
              (part) =>
                part.type === "tool-lookupTicker" ||
                part.type === "tool-getMarketMovers" ||
                part.type === "tool-getNewsSentiment" ||
                part.type === "tool-getAlpacaBars" ||
                part.type === "tool-getAlpacaMarketNews" ||
                part.type === "tool-getTechnicalIndicator" ||
                part.type === "tool-getInsiderActivity" ||
                part.type === "tool-getEarningsIntel" ||
                part.type === "tool-getMacroIndicator" ||
                part.type === "tool-getOptionsSentiment" ||
                part.type === "tool-webSearch",
            );
            const fallback = usedPropose
              ? "I added that as a pending idea. No trade has been placed."
              : usedLookup
                ? "I looked that up. Ask if you want the numbers again."
                : "";
            const body = (reply || fallback).slice(0, 8000);
            if (!body) return;
            const id = /^[A-Za-z0-9_-]{1,80}$/.test(assistant.id) ? assistant.id : crypto.randomUUID();
            await addChat(who.key, { id, role: "assistant", body, kind: "chat", account: null, created_at: new Date().toISOString() });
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
