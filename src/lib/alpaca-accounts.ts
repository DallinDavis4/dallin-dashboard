/**
 * The three Alpaca paper books. "100k" is the original account and the default
 * whenever a caller omits `account`. "2k" and "1k" are separate paper accounts.
 * Robinhood advice accounts are not part of this list.
 */

export const ALPACA_SLOTS = ["100k", "2k", "1k"] as const;
export type AlpacaSlot = (typeof ALPACA_SLOTS)[number];

export const PAPER_HOST = "https://paper-api.alpaca.markets";
export const LIVE_HOST = "https://api.alpaca.markets";

export const SLOT_LABEL: Record<AlpacaSlot, string> = {
  "100k": "$100k",
  "2k": "$2k",
  "1k": "$1k",
};

/** Ledger id stored on robby_ideas. The original book keeps `alpaca_paper`. */
export type PaperLedger = "alpaca_paper" | "alpaca_paper_2k" | "alpaca_paper_1k";

const LEDGER: Record<AlpacaSlot, PaperLedger> = {
  "100k": "alpaca_paper",
  "2k": "alpaca_paper_2k",
  "1k": "alpaca_paper_1k",
};

const SLOT_BY_LEDGER: Record<PaperLedger, AlpacaSlot> = {
  alpaca_paper: "100k",
  alpaca_paper_2k: "2k",
  alpaca_paper_1k: "1k",
};

export interface AlpacaKeyNames {
  keyId: string;
  secret: string;
  /** Paper per-order cap env var. The $100k live cap stays ALPACA_MAX_ORDER_USD. */
  paperCap: string;
  paperCapDefault: number;
}

export function alpacaEnvNames(slot: AlpacaSlot): AlpacaKeyNames {
  if (slot === "2k") {
    return {
      keyId: "ALPACA_PAPER_2K_API_KEY_ID",
      secret: "ALPACA_PAPER_2K_API_SECRET_KEY",
      paperCap: "ALPACA_PAPER_2K_MAX_ORDER_USD",
      paperCapDefault: 500,
    };
  }
  if (slot === "1k") {
    return {
      keyId: "ALPACA_PAPER_1K_API_KEY_ID",
      secret: "ALPACA_PAPER_1K_API_SECRET_KEY",
      paperCap: "ALPACA_PAPER_1K_MAX_ORDER_USD",
      paperCapDefault: 250,
    };
  }
  return {
    keyId: "ALPACA_API_KEY_ID",
    secret: "ALPACA_API_SECRET_KEY",
    paperCap: "ALPACA_PAPER_MAX_ORDER_USD",
    paperCapDefault: 5000,
  };
}

export function robbyAccountForSlot(slot: AlpacaSlot): PaperLedger {
  return LEDGER[slot];
}

export function slotForRobbyAccount(account: string): AlpacaSlot | null {
  if (account === "alpaca_paper" || account === "alpaca_paper_2k" || account === "alpaca_paper_1k") return SLOT_BY_LEDGER[account];
  return null;
}

export function isPaperLedger(account: string): account is PaperLedger {
  return slotForRobbyAccount(account) != null;
}

/** Missing or blank means the original $100k account. Anything else must be an exact slot id. */
export function parseAlpacaSlot(raw: unknown): { ok: true; slot: AlpacaSlot } | { ok: false; error: string } {
  if (raw == null || raw === "") return { ok: true, slot: "100k" };
  if (raw === "100k" || raw === "2k" || raw === "1k") return { ok: true, slot: raw };
  return { ok: false, error: "account must be 100k, 2k, or 1k" };
}

/**
 * Query `account` and a JSON `account` field. Neither one means $100k.
 * If both are set they have to name the same book.
 */
export function resolveAlpacaSlot(query: unknown, bodyAccount: unknown): { ok: true; slot: AlpacaSlot } | { ok: false; error: string } {
  const querySet = query != null && query !== "";
  const bodySet = bodyAccount != null && bodyAccount !== "";
  const fromQuery = parseAlpacaSlot(querySet ? query : undefined);
  const fromBody = parseAlpacaSlot(bodySet ? bodyAccount : undefined);
  if (querySet && !fromQuery.ok) return fromQuery;
  if (bodySet && !fromBody.ok) return fromBody;
  if (querySet && bodySet && fromQuery.ok && fromBody.ok && fromQuery.slot !== fromBody.slot) {
    return { ok: false, error: "account in the query and the body must match" };
  }
  if (bodySet && fromBody.ok) return fromBody;
  if (querySet && fromQuery.ok) return fromQuery;
  return { ok: true, slot: "100k" };
}

/** Paper cap for one book. $100k keeps the existing 5000 default. $2k defaults to 500. $1k defaults to 250. */
export function paperCapForSlot(slot: AlpacaSlot, raw: string | undefined, parse: (raw: string | undefined, fallback: number) => number): number {
  const names = alpacaEnvNames(slot);
  return parse(raw, names.paperCapDefault);
}

/**
 * Host for one book. The $2k and $1k books are always the paper API.
 * The $100k book follows ALPACA_ENV, and a demo test URL wins for every book.
 */
export function alpacaTradingHost(slot: AlpacaSlot, env: { alpacaEnv?: string; testUrl?: string }): string {
  if (env.testUrl) return env.testUrl.replace(/\/$/, "");
  if (slot !== "100k") return PAPER_HOST;
  return env.alpacaEnv?.trim().toLowerCase() === "live" ? LIVE_HOST : PAPER_HOST;
}

export function slotMode(slot: AlpacaSlot, alpacaEnv: string | undefined): "paper" | "live" {
  if (slot !== "100k") return "paper";
  return alpacaEnv?.trim().toLowerCase() === "live" ? "live" : "paper";
}

export function missingAlpacaMessage(slot: AlpacaSlot): string {
  const names = alpacaEnvNames(slot);
  return `${SLOT_LABEL[slot]} paper account is not connected. Add ${names.keyId} and ${names.secret} in Vercel, then redeploy.`;
}

/** Append `account` only when it is not the default, so existing $100k URLs stay the same. */
export function withAccountQuery(url: string, slot: AlpacaSlot): string {
  if (slot === "100k") return url;
  return `${url}${url.includes("?") ? "&" : "?"}account=${slot}`;
}
