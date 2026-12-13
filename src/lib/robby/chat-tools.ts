import { tool } from "ai";
import { RobbyError } from "@/lib/robby/errors";
import { PROPOSE_TOOL_DESCRIPTION } from "@/lib/robby/prompt";
import { ideaBodySchema, parseIdeaInput } from "@/lib/robby/schema";
import { createIdea } from "@/lib/robby/service";

/** The one tool Robby's chat may use: save a pending idea. It cannot approve one or reach a broker. */
export const proposeIdeaTool = tool({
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
});
