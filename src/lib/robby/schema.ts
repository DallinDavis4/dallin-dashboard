import { z } from "zod";
import { etDateString, tradingDayClose } from "./expiry";
import { classifyInstrument } from "./instrument";
import { occMatches } from "./occ";
import { isPaperLedger } from "@/lib/alpaca-accounts";
import { normalizeMessageAccount } from "./message-target";
import { ROBBY_ACCOUNTS, type IdeaDraft, type OptionsStructure, type RobbyAccount } from "./types";

const ticker = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9./-]{0,23}$/, "use a ticker like VTI, BTC/USD, or CSCO");

export const optionsSchema = z
  .object({
    structure: z.enum(["long_call", "long_put"]).describe("Defined-risk only. Long calls and puts. No spreads, no naked shorts."),
    expiration: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"),
    strike: z.number().finite().positive().max(1_000_000),
    contracts: z.number().int().positive().max(100),
    premium_usd: z.number().finite().positive().max(10_000_000).describe("Total premium paid, in dollars. This is the max loss."),
    max_loss_usd: z.number().finite().positive().max(10_000_000).describe("Must equal premium_usd."),
    breakeven: z.number().finite().positive().max(1_000_000),
  })
  .strict();

export const ideaBodySchema = z
  .object({
    client_key: z
      .string()
      .min(8)
      .max(80)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional()
      .describe("Idempotency key. Repeating it updates the pending idea instead of creating another."),
    ticker,
    account: z.enum(ROBBY_ACCOUNTS).describe("alpaca_paper ($100k) and alpaca_paper_1k can be confirmed into that Alpaca paper account. mcp and individual are advice only."),
    instrument: z
      .enum(["equity", "option", "crypto"])
      .optional()
      .describe("equity, option, or crypto. On alpaca_paper these can be confirmed. On mcp or individual they are advice only."),
    occ_symbol: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{1,6}\d{6}[CP]\d{8}$/)
      .nullable()
      .optional()
      .describe("OCC symbol, for example CSCO270416C00110000. Required for an alpaca_paper option."),
    contracts: z.number().int().positive().max(100).nullable().optional(),
    order_qty: z.number().positive().max(1_000_000).nullable().optional().describe("Coin quantity for a crypto order. Omit when sending a dollar amount."),
    call: z.enum(["buy", "sell", "trim", "wait", "skip"]),
    side: z.enum(["buy", "sell", "trim"]).nullable().optional(),
    amount_usd: z.number().finite().positive().max(10_000_000).nullable().optional(),
    order_type: z.enum(["market", "limit"]).nullable().optional(),
    limit_price: z.number().finite().positive().max(1_000_000).nullable().optional(),
    thesis: z.string().trim().min(1).max(2000),
    risks: z.string().trim().min(1).max(2000).nullable().optional(),
    options: optionsSchema.nullable().optional(),
    reference_price: z
      .number()
      .finite()
      .positive()
      .max(1_000_000)
      .nullable()
      .optional()
      .describe("Last price used for the idea. Under $5 is rejected."),
    expires_at: z.iso.datetime({ offset: true }).optional().describe("Defaults to 16:00 America/New_York on the trading day. Cannot be later."),
  })
  .strict();

export const orderEchoSchema = z
  .object({
    ticker,
    account: z.enum(ROBBY_ACCOUNTS),
    call: z.enum(["buy", "sell", "trim", "wait", "skip"]),
    side: z.enum(["buy", "sell", "trim"]),
    amount_usd: z.number().finite().positive().max(10_000_000),
    order_type: z.enum(["market", "limit"]),
    limit_price: z.number().finite().positive().max(1_000_000).nullable(),
    options: optionsSchema.nullable(),
    thesis: z.string().trim().min(1).max(2000),
    risks: z.string().trim().min(1).max(2000).nullable(),
    qty: z.number().finite().positive().max(100_000).nullable(),
    notional: z.number().finite().positive().max(10_000_000).nullable(),
    occ_symbol: z.string().trim().toUpperCase().regex(/^[A-Z]{1,6}\d{6}[CP]\d{8}$/).nullable(),
    contracts: z.number().int().positive().max(100).nullable(),
    time_in_force: z.enum(["day", "gtc"]).nullable(),
  })
  .strict();

const holdingSchema = z
  .object({
    ticker,
    market_value_usd: z.number().finite().nonnegative().max(1_000_000_000),
    cost_basis_usd: z.number().finite().nonnegative().max(1_000_000_000).nullable().optional(),
    shares: z.number().finite().nonnegative().max(1_000_000_000).nullable().optional(),
    weight: z.number().finite().min(0).max(1).nullable().optional(),
    asset_class: z.enum(["stock_fund", "dividend_fund", "bond", "stock", "crypto", "cash", "other"]).nullable().optional(),
    sector: z.string().trim().min(1).max(40).nullable().optional(),
  })
  .strict();

const accountSnapshotSchema = z
  .object({
    account: z.enum(ROBBY_ACCOUNTS),
    equity_usd: z.number().finite().nonnegative().max(1_000_000_000),
    cash_usd: z.number().finite().nonnegative().max(1_000_000_000),
    peak_equity_usd: z.number().finite().positive().max(1_000_000_000).nullable().optional(),
    holdings: z.array(holdingSchema).max(200),
  })
  .strict();

export const snapshotBodySchema = z
  .object({
    as_of: z.iso.datetime({ offset: true }).optional(),
    accounts: z.array(accountSnapshotSchema).min(1).max(5),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = value.accounts.map((a) => a.account);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["accounts"], message: "each account may appear once" });
    }
  });

export const resultBodySchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("executed"), fill_price: z.number().finite().positive().max(1_000_000) }).strict(),
  z.object({ status: z.literal("failed"), reason: z.string().trim().min(1).max(500) }).strict(),
]);

const messageAccountSchema = z
  .string()
  .trim()
  .refine((value) => normalizeMessageAccount(value) != null, {
    message: "account must be alpaca_paper, alpaca_paper_1k, mcp, or individual",
  })
  .transform((value) => normalizeMessageAccount(value) as RobbyAccount);

export const externalMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(4000),
    kind: z.enum(["chat", "weekly_recap"]).optional(),
    account: messageAccountSchema.optional(),
  })
  .strict();

export type SnapshotBody = z.infer<typeof snapshotBodySchema>;

export interface ParseFailure {
  ok: false;
  error: string;
  issues: z.ZodError["issues"];
}

export interface ParseSuccess {
  ok: true;
  value: IdeaDraft;
}

function round(n: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}

function realDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function ideaSchema(now: Date) {
  return ideaBodySchema.superRefine((value, ctx) => {
    const executable = value.call === "buy" || value.call === "sell" || value.call === "trim";
    if (executable) {
      if (value.side !== value.call) ctx.addIssue({ code: "custom", path: ["side"], message: "side must match the call" });
      if (value.amount_usd == null) ctx.addIssue({ code: "custom", path: ["amount_usd"], message: "amount_usd is required" });
      if (!value.order_type) ctx.addIssue({ code: "custom", path: ["order_type"], message: "order_type is required" });
      if (!value.risks) ctx.addIssue({ code: "custom", path: ["risks"], message: "risks are required" });
      if (value.order_type === "limit" && value.limit_price == null) {
        ctx.addIssue({ code: "custom", path: ["limit_price"], message: "limit orders need a limit_price" });
      }
      if (value.order_type === "market" && value.limit_price != null) {
        ctx.addIssue({ code: "custom", path: ["limit_price"], message: "market orders cannot include a limit_price" });
      }
    } else {
      if (value.side != null) ctx.addIssue({ code: "custom", path: ["side"], message: "wait and skip are not orders" });
      if (value.amount_usd != null) ctx.addIssue({ code: "custom", path: ["amount_usd"], message: "wait and skip have no amount" });
      if (value.order_type != null) ctx.addIssue({ code: "custom", path: ["order_type"], message: "wait and skip have no order" });
      if (value.limit_price != null) ctx.addIssue({ code: "custom", path: ["limit_price"], message: "wait and skip have no limit" });
      if (value.options != null) ctx.addIssue({ code: "custom", path: ["options"], message: "wait and skip have no options structure" });
    }

    if (classifyInstrument(value.ticker, value.options, value.instrument) === "equity" && value.reference_price != null && value.reference_price < 5) {
      ctx.addIssue({ code: "custom", path: ["reference_price"], message: "no penny stocks (price under $5)" });
    }

    if (value.options) {
      const closing = value.call === "sell" || value.call === "trim";
      const premiumGap = Math.abs(value.options.max_loss_usd - value.options.premium_usd);
      if (!closing && premiumGap > 0.009) {
        ctx.addIssue({ code: "custom", path: ["options", "max_loss_usd"], message: "max loss must equal the premium paid" });
      }
      if (closing && value.options.max_loss_usd !== 0 && premiumGap > 0.009) {
        ctx.addIssue({ code: "custom", path: ["options", "max_loss_usd"], message: "a closing option sets max loss to 0, or to the premium" });
      }
      if (!realDate(value.options.expiration)) {
        ctx.addIssue({ code: "custom", path: ["options", "expiration"], message: "expiration is not a real date" });
      } else if (value.options.expiration < etDateString(now)) {
        ctx.addIssue({ code: "custom", path: ["options", "expiration"], message: "expiration must be today or later" });
      }
      if (value.amount_usd != null && Math.abs(value.amount_usd - value.options.premium_usd) > 0.009) {
        ctx.addIssue({ code: "custom", path: ["amount_usd"], message: "amount_usd must equal the option premium" });
      }
    }

    const instrument = classifyInstrument(value.ticker, value.options, value.instrument);
    const actionable = value.call === "buy" || value.call === "sell" || value.call === "trim";
    if (isPaperLedger(value.account) && instrument === "option" && actionable) {
      if (!value.occ_symbol) ctx.addIssue({ code: "custom", path: ["occ_symbol"], message: "an Alpaca paper option needs an OCC symbol" });
      if (!value.options || !value.occ_symbol || !occMatches({
        symbol: value.occ_symbol,
        underlying: value.ticker,
        expiration: value.options.expiration,
        strike: value.options.strike,
        structure: value.options.structure,
      })) {
        ctx.addIssue({ code: "custom", path: ["occ_symbol"], message: "OCC symbol must match the underlying, expiration, strike, and call or put" });
      }
      if (value.order_type !== "limit" || value.limit_price == null) {
        ctx.addIssue({ code: "custom", path: ["limit_price"], message: "options are limit orders at a per-share price" });
      }
      const contracts = value.contracts ?? value.options?.contracts;
      if (!contracts) ctx.addIssue({ code: "custom", path: ["contracts"], message: "contracts are required" });
      if (value.limit_price != null && contracts && value.options) {
        const premium = Math.round(value.limit_price * 100 * contracts * 100) / 100;
        if (Math.abs(premium - value.options.premium_usd) > 0.05) {
          ctx.addIssue({ code: "custom", path: ["options", "premium_usd"], message: "premium must equal the per-share limit times 100 times contracts" });
        }
      }
    }
    if (isPaperLedger(value.account) && instrument === "crypto" && actionable) {
      if (!/^[A-Z]{2,10}\/USD$/.test(value.ticker)) {
        ctx.addIssue({ code: "custom", path: ["ticker"], message: "use a pair like BTC/USD" });
      }
      if (value.options) ctx.addIssue({ code: "custom", path: ["options"], message: "crypto orders have no options structure" });
      if (value.order_type === "market" && (value.amount_usd == null || value.order_qty != null || value.limit_price != null)) {
        ctx.addIssue({ code: "custom", path: ["amount_usd"], message: "a crypto market order is a dollar amount, with no coin quantity or limit" });
      }
      if (value.order_type === "limit" && (value.order_qty == null || value.limit_price == null)) {
        ctx.addIssue({ code: "custom", path: ["order_qty"], message: "a crypto limit order needs a coin quantity and a limit price" });
      }
    }

    if (value.expires_at) {
      const exp = new Date(value.expires_at);
      const close = tradingDayClose(now).getTime();
      if (Number.isNaN(exp.getTime()) || exp.getTime() <= now.getTime()) {
        ctx.addIssue({ code: "custom", path: ["expires_at"], message: "expires_at must be in the future" });
      } else if (exp.getTime() > close + 1000) {
        ctx.addIssue({ code: "custom", path: ["expires_at"], message: "expires_at cannot be later than the end of the trading day" });
      }
    }
  });
}

function normalizeOptions(options: z.infer<typeof optionsSchema> | null | undefined): OptionsStructure | null {
  if (!options) return null;
  return {
    structure: options.structure,
    expiration: options.expiration,
    strike: round(options.strike, 4),
    contracts: options.contracts,
    premium_usd: round(options.premium_usd, 2),
    max_loss_usd: round(options.max_loss_usd, 2),
    breakeven: round(options.breakeven, 4),
  };
}

export function formatIssues(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ");
}

export function parseIdeaInput(data: unknown, now = new Date()): ParseSuccess | ParseFailure {
  const parsed = ideaSchema(now).safeParse(data);
  if (!parsed.success) return { ok: false, error: formatIssues(parsed.error), issues: parsed.error.issues };
  const value = parsed.data;
  const expires = value.expires_at ? new Date(value.expires_at) : tradingDayClose(now);
  const draft: IdeaDraft = {
    client_key: value.client_key,
    ticker: value.ticker,
    account: value.account,
    call: value.call,
    side: value.side ?? null,
    amount_usd: value.amount_usd == null ? null : round(value.amount_usd, 2),
    order_type: value.order_type ?? null,
    limit_price: value.limit_price == null ? null : round(value.limit_price, 4),
    thesis: value.thesis,
    risks: value.risks ?? null,
    options: normalizeOptions(value.options),
    reference_price: value.reference_price == null ? null : round(value.reference_price, 4),
    expires_at: expires.toISOString(),
    instrument: classifyInstrument(value.ticker, value.options, value.instrument),
    occ_symbol: value.occ_symbol ?? null,
    contracts: value.contracts ?? value.options?.contracts ?? null,
    order_qty: value.order_qty ?? null,
  };
  return { ok: true, value: draft };
}

export function parseSnapshot(data: unknown, now = new Date()): { ok: true; value: SnapshotBody & { as_of: string } } | ParseFailure {
  const parsed = snapshotBodySchema.safeParse(data);
  if (!parsed.success) return { ok: false, error: formatIssues(parsed.error), issues: parsed.error.issues };
  return { ok: true, value: { ...parsed.data, as_of: parsed.data.as_of ?? now.toISOString() } };
}
