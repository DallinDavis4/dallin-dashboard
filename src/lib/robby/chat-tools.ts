import { tool } from "ai";
import { allowedIdeaAccounts, type ChatDesk } from "@/lib/robby/chat-context";
import { RobbyError } from "@/lib/robby/errors";
import { PROPOSE_TOOL_DESCRIPTION, proposeToolDescription } from "@/lib/robby/prompt";
import { ideaBodySchema, parseIdeaInput } from "@/lib/robby/schema";
import { createIdea } from "@/lib/robby/service";
import type { RobbyAccount } from "@/lib/robby/types";

function lockedAccountError(allowed: readonly RobbyAccount[]): string {
  if (allowed.length === 1) return `This chat can only save ideas on ${allowed[0]}.`;
  return `This chat can only save ideas on ${allowed.join(", ")}.`;
}

/** Save a pending idea. It cannot approve one or reach a broker. Alpaca chat is locked to one paper book. */
export function proposeIdeaToolFor(desk: ChatDesk = { desk: "advice" }) {
  const allowed = allowedIdeaAccounts(desk);
  return tool({
    description: desk.desk === "alpaca" ? proposeToolDescription(desk, allowed) : PROPOSE_TOOL_DESCRIPTION,
    inputSchema: ideaBodySchema.omit({ client_key: true }),
    execute: async (input) => {
      try {
        if (!allowed.includes(input.account)) return { ok: false as const, error: lockedAccountError(allowed) };
        const idea = parseIdeaInput(input, new Date());
        if (!idea.ok) return { ok: false as const, error: idea.error };
        if (!allowed.includes(idea.value.account)) return { ok: false as const, error: lockedAccountError(allowed) };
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
}

/** The one tool Robby's chat may use: save a pending idea. It cannot approve one or reach a broker. */
export const proposeIdeaTool = proposeIdeaToolFor();
