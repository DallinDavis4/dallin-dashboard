"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import { useState, useTransition } from "react";
import { issueAgentToken, type TokenResult } from "./actions";

type Preset = { name: string; label: string; can_write: string[]; note: string };

export function TokenPanel({ presets }: { presets: Preset[] }) {
  const [result, setResult] = useState<TokenResult | null>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);

  const issue = (p: Preset) => {
    if (!confirm(`Issue a new token for ${p.label}? Any token it already has stops working.`)) return;
    setCopied(false);
    start(async () => setResult(await issueAgentToken(p.name)));
  };

  return (
    <div className="space-y-4">
      {presets.map((p) => (
        <div key={p.name} className="glass hud flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-sm text-ink">{p.label}</div>
            <div className="label !text-[9px]">writes: {p.can_write.join(", ")}</div>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => issue(p)}
            className="flex items-center gap-2 rounded border border-cyan/40 px-3 py-1.5 font-display text-[10px] tracking-[0.2em] text-cyan transition hover:bg-cyan/10 disabled:opacity-50"
          >
            <KeyRound className="size-3.5" aria-hidden /> ISSUE TOKEN
          </button>
        </div>
      ))}

      {result && !result.ok && <p className="text-sm text-red">{result.error}</p>}
      {result?.ok && (
        <div className="glass hud space-y-3 px-4 py-4" role="status">
          <div className="label">New token for {result.name}, shown once</div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-black/40 px-2 py-1.5 font-mono text-xs text-ink">{result.token}</code>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(result.token).then(() => setCopied(true))}
              className="grid size-8 shrink-0 place-items-center rounded border border-edge text-ink-dim hover:text-ink"
              aria-label="Copy token"
            >
              {copied ? <Check className="size-4 text-green" /> : <Copy className="size-4" />}
            </button>
          </div>
          <p className="text-sm text-ink-dim">{result.note}</p>
        </div>
      )}
    </div>
  );
}
