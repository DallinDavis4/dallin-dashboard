import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { connection } from "next/server";
import { z } from "zod";
import * as actions from "@/lib/agents/actions";
import { authenticateAgent, ForbiddenError } from "@/lib/agents/auth";
import { postActivityInput, recordMetricInput, setAgentStatusInput, upsertCardInput } from "@/lib/agents/schemas";
import type { AgentRecord } from "@/lib/types";


type Ctx = { http?: { authInfo?: AuthInfo } };

function agentFrom(ctx: Ctx): AgentRecord {
  const agent = ctx.http?.authInfo?.extra?.agent as AgentRecord | undefined;
  // withMcpAuth({ required: true }) already rejected unauthenticated requests; this is a second check.
  if (!agent) throw new ForbiddenError("Not authenticated.");
  return agent;
}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function err(e: unknown) {
  const message =
    e instanceof ForbiddenError ? e.message : "The dashboard could not complete that request.";
  if (!(e instanceof ForbiddenError)) console.error("[mcp]", e);
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

/** Wraps a tool body so permission errors come back as tool errors, and nothing internal leaks. */
function tool<I>(fn: (agent: AgentRecord, input: I) => Promise<unknown>) {
  return async (input: I, ctx: Ctx) => {
    try {
      return ok(await fn(agentFrom(ctx), input));
    } catch (e) {
      return err(e);
    }
  };
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "get_snapshot",
      {
        title: "Get dashboard snapshot",
        description:
          "Returns every card on Dallin's work dashboard plus the 20 most recent activity items and which agents are online. Use it to brief on current status.",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      tool(async () => actions.getSnapshot()),
    );

    server.registerTool(
      "upsert_card",
      {
        title: "Create or update a card",
        description:
          "Creates or updates one dashboard tile by its key. Fields you leave out keep their current value; `data` is merged into the existing data.",
        inputSchema: upsertCardInput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      tool(actions.upsertCard),
    );

    server.registerTool(
      "post_activity",
      {
        title: "Post to the live feed",
        description: "Adds one item to the dashboard's live activity feed. Use kind 'alert' only for things that need attention.",
        inputSchema: postActivityInput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      tool(actions.postActivity),
    );

    server.registerTool(
      "record_metric",
      {
        title: "Record a metric reading",
        description: "Adds one reading to a metric's time series (shown as a sparkline on cards whose data.metric matches).",
        inputSchema: recordMetricInput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      tool(actions.recordMetric),
    );

    server.registerTool(
      "set_agent_status",
      {
        title: "Set my status",
        description: "Marks the calling agent busy, idle or down on the dashboard's status bar.",
        inputSchema: setAgentStatusInput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      tool(actions.setAgentStatus),
    );
  },
  { serverInfo: { name: "work-dashboard", version: "0.1.0" } },
);

async function verifyToken(_req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  const agent = await authenticateAgent(bearerToken);
  if (!agent) return undefined;
  return {
    token: bearerToken!,
    clientId: agent.name,
    scopes: agent.can_write.map((t) => `write:${t}`),
    extra: { agent },
  };
}

const authHandler = withMcpAuth(handler, verifyToken, { required: true });

async function route(req: Request) {
  await connection();
  return authHandler(req);
}

export { route as GET, route as POST, route as DELETE };
