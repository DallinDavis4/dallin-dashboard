import "server-only";
import { NextResponse } from "next/server";
import { redact } from "./keys";
import { runAlphaVantage, alphaVantageConfigured } from "./client";
import { AvInput, AvUnavailable } from "./types";

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

/** Shared reader for the Robby bearer routes and the signed-in trading panel. */
export async function handleAlphaVantage(url: URL, kind: string): Promise<NextResponse> {
  try {
    if (!alphaVantageConfigured()) return json({ error: "alpha_vantage_not_configured" }, 503);
    const result = await runAlphaVantage(kind, url);
    return json(result.body, result.status);
  } catch (error) {
    if (error instanceof AvInput) return json({ error: error.code }, error.code === "not_found" ? 404 : 400);
    if (error instanceof AvUnavailable) return json({ error: "alpha_vantage_cache_unavailable" }, 503);
    if (error instanceof Error && error.name === "AvNotConfigured") return json({ error: "alpha_vantage_not_configured" }, 503);
    const secret = process.env.ALPHA_VANTAGE_API_KEY;
    console.error("[alphavantage]", kind, redact(error instanceof Error ? error.message : "error", secret));
    return json({ error: "internal error" }, 500);
  }
}
