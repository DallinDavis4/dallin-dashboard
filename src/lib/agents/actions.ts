import "server-only";
import type { z } from "zod";
import { getStore } from "@/lib/store";
import type { AgentRecord } from "@/lib/types";
import { requireWrite } from "./auth";
import type { postActivityInput, recordMetricInput, setAgentStatusInput, upsertCardInput } from "./schemas";

/** The only write paths agents have. Each checks the agent's grant first. */

export async function upsertCard(agent: AgentRecord, input: z.infer<typeof upsertCardInput>) {
  requireWrite(agent, "cards");
  return getStore().upsertCard(input, agent.name);
}

export async function postActivity(agent: AgentRecord, input: z.infer<typeof postActivityInput>) {
  requireWrite(agent, "activity");
  return getStore().postActivity({ ...input, source: input.source ?? agent.name }, agent.name);
}

export async function recordMetric(agent: AgentRecord, input: z.infer<typeof recordMetricInput>) {
  requireWrite(agent, "metrics");
  return getStore().recordMetric({ ...input, source: agent.name });
}

/** An agent can only set its own status. */
export async function setAgentStatus(agent: AgentRecord, input: z.infer<typeof setAgentStatusInput>) {
  requireWrite(agent, "agents");
  await getStore().setAgentStatus(agent.name, input.status);
  return { agent: agent.name, status: input.status };
}

export async function getSnapshot() {
  return getStore().getSnapshot({ activityLimit: 20, metricsLimit: 0 });
}
