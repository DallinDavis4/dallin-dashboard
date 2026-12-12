import { connection } from "next/server";
import { isDemoMode } from "@/lib/env";
import { demoEvents } from "@/lib/store/memory";
import type { ChangeEvent } from "@/lib/types";


/**
 * Demo mode only: a Server-Sent Events stream standing in for Supabase Realtime,
 * so the live page can be tried locally before any accounts exist.
 */
export async function GET(req: Request) {
  await connection();
  if (!isDemoMode) return new Response("Not found", { status: 404 });

  const encoder = new TextEncoder();
  const events = demoEvents();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (e: ChangeEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      const ping = setInterval(() => controller.enqueue(encoder.encode(`: ping\n\n`)), 15_000);
      events.on("change", send);
      controller.enqueue(encoder.encode(`: connected\n\n`));
      cleanup = () => {
        clearInterval(ping);
        events.off("change", send);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
