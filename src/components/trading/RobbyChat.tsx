"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { Send } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { AlpacaSlot } from "@/lib/alpaca-accounts";

function textOf(message: UIMessage): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("\n")
    .trim();
}

/** useChat gives the raw response text for a failed request, which is JSON like {"error":"..."}. */
function friendly(message: string): string {
  try {
    const parsed = JSON.parse(message) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error) return parsed.error;
  } catch {
    // not JSON: use as is
  }
  return message || "Robby couldn't answer. Try again.";
}

function ChatThread({
  initial,
  gateway,
  desk,
  slot,
  onProposed,
}: {
  initial: UIMessage[];
  gateway: boolean;
  desk: "advice" | "alpaca";
  slot: AlpacaSlot;
  onProposed: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const [input, setInput] = useState("");
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/robby/chat",
        prepareSendMessagesRequest({ messages }) {
          return {
            body: {
              message: messages[messages.length - 1],
              desk,
              ...(desk === "alpaca" ? { account: slot } : {}),
            },
          };
        },
      }),
    [desk, slot],
  );
  const { messages, sendMessage, status, error, setMessages } = useChat({
    id: desk === "alpaca" ? `robby-alpaca-${slot}` : "robby-advice",
    messages: initial,
    transport,
    onFinish: () => onProposed(),
  });

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  useEffect(() => {
    if (status !== "ready") return;
    const timer = setInterval(async () => {
      const res = await fetch("/api/robby/chat", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: UIMessage[] };
      const server = data.messages ?? [];
      setMessages((current) => (server.length >= current.length ? server : current));
    }, 5_000);
    return () => clearInterval(timer);
  }, [status, setMessages]);

  const busy = status === "submitted" || status === "streaming";
  const reduce = useReducedMotion();
  const send = () => {
    const text = input.trim();
    if (!text || busy || !gateway) return;
    sendMessage({ text });
    setInput("");
  };

  const empty =
    desk === "alpaca"
      ? "Ask about this paper book, a position, or a trade. A concrete call is saved as a pending idea on this Alpaca paper account. Nothing here places a trade."
      : "Ask about a position, a buy, or the target mix. A concrete call is saved as a pending idea. Nothing here places a trade.";

  return (
    <div className="flex h-[18rem] flex-col sm:h-[22rem]">
      <div ref={scroller} className="scrollbar-thin flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 && <p className="text-sm text-ink-dim">{empty}</p>}
        {messages.map((message) => {
          const body = textOf(message);
          if (!body) return null;
          const mine = message.role === "user";
          return (
            <motion.div
              key={message.id}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={mine ? "flex justify-end" : "flex justify-start"}
            >
              <div
                className={
                  mine
                    ? "max-w-[90%] rounded-2xl border border-cyan/30 bg-cyan/10 px-3 py-2 text-sm text-ink"
                    : "max-w-[90%] rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-ink"
                }
              >
                <div className="label mb-1 !text-[9px]">{mine ? "Dallin" : "Robby"}</div>
                <p className="whitespace-pre-wrap break-words">{body}</p>
              </div>
            </motion.div>
          );
        })}
        {busy && <p className="label animate-pulse">Robby is thinking…</p>}
      </div>
      {!gateway && (
        <p className="mt-2 text-sm text-amber">
          Chat needs an AI Gateway key. Set <span className="font-mono text-ink">AI_GATEWAY_API_KEY</span> locally, or deploy on Vercel so OIDC can authenticate.
        </p>
      )}
      {error && <p className="mt-2 text-sm text-red">{friendly(error.message)}</p>}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <label className="sr-only" htmlFor={inputId}>
          Message Robby
        </label>
        <textarea
          id={inputId}
          value={input}
          rows={2}
          disabled={!gateway || busy}
          placeholder={gateway ? "Ask Robby…" : "Gateway not configured"}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          className="w-full resize-none rounded-sm border border-edge bg-black/30 px-3 py-2 text-sm text-ink outline-none focus:border-cyan/70 focus:ring-1 focus:ring-cyan/40 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!gateway || busy || !input.trim()}
          className="self-end rounded-sm border border-cyan/50 bg-cyan/10 px-3 py-2 text-cyan hover:bg-cyan/20 disabled:opacity-40"
          aria-label="Send message"
        >
          <Send className="size-4" />
        </button>
      </form>
    </div>
  );
}

export function RobbyChat({
  onProposed,
  desk = "advice",
  slot = "100k",
}: {
  onProposed: () => void;
  desk?: "advice" | "alpaca";
  slot?: AlpacaSlot;
}) {
  const [initial, setInitial] = useState<UIMessage[] | null>(null);
  const [gateway, setGateway] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/robby/chat", { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { messages?: UIMessage[]; gateway?: boolean; error?: string };
        if (!res.ok) throw new Error(body.error || "Could not load chat");
        if (cancelled) return;
        setInitial(body.messages ?? []);
        setGateway(body.gateway !== false);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load chat");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-sm text-red">{error}</p>;
  if (!initial) return <p className="label animate-pulse">Opening channel…</p>;
  return <ChatThread initial={initial} gateway={gateway} desk={desk} slot={slot} onProposed={onProposed} />;
}
