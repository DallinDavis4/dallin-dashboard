import { gateway, tool } from "ai";
import { z } from "zod";
import { getBars, getNews, hasAlpaca, latestPrice } from "@/lib/alpaca";
import { alphaVantageConfigured, runAlphaVantage } from "@/lib/alphavantage/client";
import { RANGES } from "@/lib/portfolio";
import { getAlpacaBars, getAlpacaMarketNews, type AlpacaChatLookup } from "@/lib/robby/alpaca-lookup";
import {
  avChatUrl,
  getEarningsIntel,
  getInsiderActivity,
  getMacroIndicator,
  getMarketMovers,
  getNewsSentiment,
  getOptionsSentiment,
  getTechnicalIndicator,
  lookupTicker,
  type AvChatLookup,
} from "@/lib/robby/av-lookup";
import { allowedIdeaAccounts, type ChatDesk } from "@/lib/robby/chat-context";
import { RobbyError } from "@/lib/robby/errors";
import { PROPOSE_TOOL_DESCRIPTION, proposeToolDescription } from "@/lib/robby/prompt";
import { ideaBodySchema, parseIdeaInput } from "@/lib/robby/schema";
import { createIdea } from "@/lib/robby/service";
import type { RobbyAccount } from "@/lib/robby/types";

const chatSymbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9.-]{0,11}$/, "use a ticker like IBM or BRK.B");

function liveAvLookup(): AvChatLookup {
  return {
    configured: alphaVantageConfigured,
    run: (kind, params) => runAlphaVantage(kind, avChatUrl(kind, params)),
  };
}

function liveAlpacaLookup(): AlpacaChatLookup {
  return {
    configured: () => hasAlpaca(),
    bars: (symbol, range) => getBars(symbol, range),
    news: (tickers) => getNews(tickers),
    lastPrice: (symbol) => latestPrice(symbol),
  };
}

async function safeLookup(work: () => Promise<Record<string, unknown>>, source: string): Promise<Record<string, unknown>> {
  try {
    return await work();
  } catch {
    return {
      ok: false,
      error: `${source}_upstream`,
      message: `${source} lookup failed. Say that this feed is unavailable and cross-check another source instead of inventing a number.`,
    };
  }
}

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

/** Read-only market lookups. Alpha Vantage and Alpaca are separate leads to cross-check. */
export function marketLookupTools(lookup: AvChatLookup = liveAvLookup(), alpaca: AlpacaChatLookup = liveAlpacaLookup()) {
  return {
    lookupTicker: tool({
      description: [
        "Read-only Alpha Vantage quote for one ticker. This is one price lead, not the only source of truth.",
        "Returns price, change, changePercent, volume, latestTradingDay, fetched_at, and stale.",
        "Set includeFundamentals true only when the question needs market cap, P/E, EPS, dividend yield, beta, analyst target, 52-week high/low, sector, or industry.",
        "A price check should leave includeFundamentals false so it uses at most one cached call.",
        "Cross-check the price with getAlpacaBars when the question is about a live price or trend.",
        "This cannot place, cancel, or stage an order.",
      ].join(" "),
      inputSchema: z.object({
        symbol: chatSymbol.describe("Ticker such as IBM or BRK.B"),
        includeFundamentals: z
          .boolean()
          .optional()
          .describe("True only for fundamentals or valuation. False or omitted for a quick price check."),
      }),
      execute: async (input) => safeLookup(() => lookupTicker(lookup, input), "Alpha Vantage"),
    }),
    getMarketMovers: tool({
      description: [
        "Read-only Alpha Vantage top gainers, top losers, and most actively traded tickers.",
        "Use only when asked what is moving in the market. Treat the list as a lead to cross-check, not as the only source of truth.",
        "Returns fetched_at and stale. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({}),
      execute: async () => safeLookup(() => getMarketMovers(lookup), "Alpha Vantage"),
    }),
    getNewsSentiment: tool({
      description: [
        "Read-only Alpha Vantage news sentiment headlines. This is one news lead, not a fact and not the only source of truth.",
        "Pass tickers when the question is about specific names. Omit tickers for general market news.",
        "Each item includes title, source, timePublished, overallSentimentLabel, and tickerSentiment.",
        "Cross-check with getAlpacaMarketNews. Returns fetched_at and stale. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        tickers: z.array(chatSymbol).max(8).optional().describe("Optional tickers, up to 8. Omit for general market news."),
        limit: z.number().int().min(1).max(15).optional().describe("Headline count, default 8, max 15."),
      }),
      execute: async (input) => safeLookup(() => getNewsSentiment(lookup, input), "Alpha Vantage"),
    }),
    getAlpacaBars: tool({
      description: [
        "Read-only Alpaca IEX bars and last trade for one ticker.",
        "Use this to cross-check Alpha Vantage price action and recent trend.",
        "range is 1D, 1W, 1M, 3M, 1Y, or ALL. Default 1W.",
        "Returns lastPrice, trend, and a short bar sample. IEX is one feed, not the consolidated tape. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        symbol: chatSymbol.describe("Ticker such as IBM or BRK.B"),
        range: z.enum(RANGES).optional().describe("Chart range. Default 1W."),
      }),
      execute: async (input) => safeLookup(() => getAlpacaBars(alpaca, input), "Alpaca"),
    }),
    getAlpacaMarketNews: tool({
      description: [
        "Read-only Alpaca news headlines. This is one news lead, not a fact and not the only source of truth.",
        "Pass tickers when the question is about specific names. Omit tickers for broader market news.",
        "Each item includes headline, summary, source, url, symbols, and created_at.",
        "Cross-check with getNewsSentiment. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        tickers: z.array(chatSymbol).max(8).optional().describe("Optional tickers, up to 8. Omit for general market news."),
        limit: z.number().int().min(1).max(15).optional().describe("Headline count, default 8, max 15."),
      }),
      execute: async (input) => safeLookup(() => getAlpacaMarketNews(alpaca, input), "Alpaca"),
    }),
    getTechnicalIndicator: tool({
      description: [
        "Read-only Alpha Vantage technical indicator for one ticker: RSI, SMA, EMA, BBANDS, or ATR.",
        "Call this only when Dallin asks about that specific indicator. Default interval daily. RSI and ATR default to 14 periods; SMA, EMA, and BBANDS default to 20.",
        "Returns the latest readings and a short trend. This is one lead, not a trade signal by itself. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        symbol: chatSymbol,
        indicator: z.enum(["RSI", "SMA", "EMA", "BBANDS", "ATR"]).optional(),
        interval: z.enum(["daily", "weekly"]).optional(),
        time_period: z.number().int().min(2).max(200).optional(),
      }),
      execute: async (input) => safeLookup(() => getTechnicalIndicator(lookup, input), "Alpha Vantage"),
    }),
    getInsiderActivity: tool({
      description: [
        "Read-only Alpha Vantage insider, institutional, or congressional activity for one ticker.",
        "mode defaults to insider. Use institutional or congress only when asked.",
        "Returns about 10 recent rows with dates, size, and buy/sell direction. This is a lead, not a fact. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        symbol: chatSymbol,
        mode: z.enum(["insider", "institutional", "congress"]).optional(),
      }),
      execute: async (input) => safeLookup(() => getInsiderActivity(lookup, input), "Alpha Vantage"),
    }),
    getEarningsIntel: tool({
      description: [
        "Read-only Alpha Vantage earnings research for one ticker.",
        "mode history returns recent quarterly surprises. estimates returns analyst EPS and revenue estimates. calendar returns upcoming report dates. transcript needs quarter like 2026Q3 and returns truncated highlights.",
        "Call only the mode the question needs. Cross-check with webSearch and primary filings. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        symbol: chatSymbol,
        mode: z.enum(["history", "estimates", "calendar", "transcript"]).optional(),
        quarter: z.string().regex(/^\d{4}Q[1-4]$/).optional().describe("Required for transcript, for example 2026Q3."),
        horizon: z.enum(["3month", "6month", "12month"]).optional(),
      }),
      execute: async (input) => safeLookup(() => getEarningsIntel(lookup, input), "Alpha Vantage"),
    }),
    getMacroIndicator: tool({
      description: [
        "Read-only Alpha Vantage macro series: TREASURY_YIELD (default 10year), FEDERAL_FUNDS_RATE, CPI, UNEMPLOYMENT, or REAL_GDP.",
        "Call only when Dallin asks about rates, inflation, jobs, or GDP. Returns the latest observations. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        indicator: z.enum(["TREASURY_YIELD", "FEDERAL_FUNDS_RATE", "CPI", "UNEMPLOYMENT", "REAL_GDP"]).optional(),
        maturity: z.enum(["3month", "2year", "5year", "7year", "10year", "30year"]).optional(),
      }),
      execute: async (input) => safeLookup(() => getMacroIndicator(lookup, input), "Alpha Vantage"),
    }),
    getOptionsSentiment: tool({
      description: [
        "Read-only Alpha Vantage options sentiment for one ticker: put_call ratio or volume_oi.",
        "Skip full option chains. Call only when asked about put/call or volume versus open interest. This cannot place an order.",
      ].join(" "),
      inputSchema: z.object({
        symbol: chatSymbol,
        metric: z.enum(["put_call", "volume_oi"]).optional(),
      }),
      execute: async (input) => safeLookup(() => getOptionsSentiment(lookup, input), "Alpha Vantage"),
    }),
  };
}

/**
 * Live web search through AI Gateway's Perplexity tool.
 * Uses the existing Gateway key or Vercel OIDC. No extra search API key.
 */
export function webSearchTool() {
  return gateway.tools.perplexitySearch({
    maxResults: 8,
    country: "US",
    searchLanguageFilter: ["en"],
  });
}

/** Save a pending idea. Read-only market lookups and web search are added by the chat route. */
export const proposeIdeaTool = proposeIdeaToolFor();
