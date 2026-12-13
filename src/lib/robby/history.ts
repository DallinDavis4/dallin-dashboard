export interface HistoryLine {
  role: "user" | "assistant";
  body: string;
}

/**
 * Turns saved chat lines into model messages the provider will accept: it must start with a user turn
 * and alternate roles. A failed send leaves a lone user line, and the 200 line trim can leave a leading reply.
 */
export function modelHistory(lines: HistoryLine[]): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const line of lines) {
    const last = out[out.length - 1];
    if (last && last.role === line.role) last.content += `\n\n${line.body}`;
    else if (last || line.role === "user") out.push({ role: line.role, content: line.body });
  }
  return out;
}

/** A short, safe reason for the chat box. Never includes keys or raw provider payloads. */
export function chatErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  console.error("[robby] chat stream", raw.slice(0, 300));
  if (/rate.?limit|429/i.test(raw)) return "Robby is being rate limited. Try again in a minute.";
  if (/credit|billing|payment|402/i.test(raw)) return "The Vercel AI Gateway is out of credit. Add credit in the Vercel dashboard under AI Gateway, then Credits, for the team that hosts this dashboard.";
  if (/api key|unauthori[sz]ed|oidc|authentication|401|403/i.test(raw)) return "The AI Gateway key was rejected. Check AI_GATEWAY_API_KEY.";
  if (/model/i.test(raw) && /not found|unknown|invalid|404/i.test(raw)) return "The Robby model isn't available on the AI Gateway.";
  return "Robby couldn't answer. Try again.";
}
