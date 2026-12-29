import "server-only";
import { alpacaEnvNames } from "@/lib/alpaca-accounts";
import { AlpacaError, currentAlpacaSlot, hasAlpaca, tradingBaseUrl } from "@/lib/alpaca";
import { isDemoMode } from "@/lib/env";
import {
  calendarSearch,
  corporateActionsSearch,
  optionBarsSearch,
  optionQuotesSearch,
  stockBarsSearch,
  stockLatestSearch,
  type CalendarQuery,
  type CorporateActionsQuery,
  type OptionBarsQuery,
  type OptionQuotesQuery,
  type StockBarsQuery,
  type StockLatestQuery,
} from "@/lib/robby/alpaca-data-query";
import {
  mostActivesTop,
  moversTop,
  optionsSearch,
  type OptionsQuery,
  type ScreenerQuery,
} from "@/lib/robby/alpaca-market-query";

const DATA_HOST = "https://data.alpaca.markets";

export type OptionContractSnapshot = {
  symbol: string;
  latestQuote: unknown;
  latestTrade: unknown;
  impliedVolatility: unknown;
  greeks: unknown;
};

export type OptionChainResult = {
  symbol: string;
  feed: OptionsQuery["feed"];
  count: number;
  contracts: OptionContractSnapshot[];
  next_page_token: string | null;
};

function dataBase(): string {
  if (isDemoMode && process.env.ALPACA_TEST_URL) return process.env.ALPACA_TEST_URL.replace(/\/$/, "");
  return DATA_HOST;
}

async function alpacaGet(base: string, path: string, timeoutMs: number): Promise<unknown> {
  const slot = currentAlpacaSlot();
  const names = alpacaEnvNames(slot);
  if (!hasAlpaca(slot)) throw new AlpacaError("Alpaca is not connected", 503);
  const res = await fetch(base + path, {
    method: "GET",
    headers: {
      "APCA-API-KEY-ID": process.env[names.keyId]!,
      "APCA-API-SECRET-KEY": process.env[names.secret]!,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new AlpacaError(json.message ?? `Alpaca error ${res.status}`, res.status);
  return json;
}

async function getMarketJson(path: string, timeoutMs = 10_000): Promise<unknown> {
  return alpacaGet(dataBase(), path, timeoutMs);
}

async function getTradingJson(path: string): Promise<unknown> {
  return alpacaGet(tradingBaseUrl(), path, 10_000);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function snapshotField(snapshot: Record<string, unknown> | null, camel: string, snake: string): unknown {
  if (!snapshot) return null;
  if (camel in snapshot) return snapshot[camel] ?? null;
  if (snake in snapshot) return snapshot[snake] ?? null;
  return null;
}

/** Latest option-chain snapshots for one underlying. Read only. */
export async function getOptionChain(query: OptionsQuery): Promise<OptionChainResult> {
  const raw = asRecord(await getMarketJson(`/v1beta1/options/snapshots/${encodeURIComponent(query.symbol)}?${optionsSearch(query)}`));
  const snapshots = asRecord(raw?.snapshots) ?? {};
  const contracts: OptionContractSnapshot[] = Object.entries(snapshots).map(([symbol, value]) => {
    const snapshot = asRecord(value);
    return {
      symbol,
      latestQuote: snapshotField(snapshot, "latestQuote", "latest_quote"),
      latestTrade: snapshotField(snapshot, "latestTrade", "latest_trade"),
      impliedVolatility: snapshotField(snapshot, "impliedVolatility", "implied_volatility"),
      greeks: snapshotField(snapshot, "greeks", "greeks"),
    };
  });
  const token = raw?.next_page_token;
  return {
    symbol: query.symbol,
    feed: query.feed,
    count: contracts.length,
    contracts,
    next_page_token: typeof token === "string" && token !== "" ? token : null,
  };
}

export async function getMostActives(query: ScreenerQuery): Promise<unknown> {
  const params = new URLSearchParams({ by: query.by, top: String(mostActivesTop(query)) });
  return getMarketJson(`/v1beta1/screener/stocks/most-actives?${params.toString()}`);
}

export async function getMovers(query: ScreenerQuery): Promise<unknown> {
  const params = new URLSearchParams({ top: String(moversTop(query)) });
  return getMarketJson(`/v1beta1/screener/${encodeURIComponent(query.market_type)}/movers?${params.toString()}`);
}

/** One or both screener sections. `type=both` fetches the two Alpaca endpoints in parallel. */
export async function getScreener(query: ScreenerQuery): Promise<Record<string, unknown>> {
  if (query.type === "most-actives") return { mostActives: await getMostActives(query) };
  if (query.type === "movers") return { movers: await getMovers(query) };
  const [mostActives, movers] = await Promise.all([getMostActives(query), getMovers(query)]);
  return { mostActives, movers };
}

/** Raw option-chain snapshots. One Alpaca page. Read only. */
export async function getOptionChainRaw(query: OptionsQuery): Promise<unknown> {
  return getMarketJson(`/v1beta1/options/snapshots/${encodeURIComponent(query.symbol)}?${optionsSearch(query)}`);
}

/** One page of historical stock bars. The client follows next_page_token. */
export async function getStockBars(query: StockBarsQuery): Promise<unknown> {
  return getMarketJson(`/v2/stocks/bars?${stockBarsSearch(query)}`, 20_000);
}

export async function getStockQuotes(query: StockLatestQuery): Promise<unknown> {
  return getMarketJson(`/v2/stocks/quotes/latest?${stockLatestSearch(query)}`);
}

export async function getStockTrades(query: StockLatestQuery): Promise<unknown> {
  return getMarketJson(`/v2/stocks/trades/latest?${stockLatestSearch(query)}`);
}

export async function getStockSnapshots(query: StockLatestQuery): Promise<unknown> {
  return getMarketJson(`/v2/stocks/snapshots?${stockLatestSearch(query)}`);
}

/** One page of historical option bars. Read only. */
export async function getOptionBars(query: OptionBarsQuery): Promise<unknown> {
  return getMarketJson(`/v1beta1/options/bars?${optionBarsSearch(query)}`, 20_000);
}

export async function getOptionQuotes(query: OptionQuotesQuery): Promise<unknown> {
  return getMarketJson(`/v1beta1/options/quotes/latest?${optionQuotesSearch(query)}`);
}

export async function getCorporateActions(query: CorporateActionsQuery): Promise<unknown> {
  return getMarketJson(`/v1/corporate-actions?${corporateActionsSearch(query)}`);
}

/** US market calendar from the trading API. Read only. */
export async function getMarketCalendar(query: CalendarQuery): Promise<unknown> {
  const search = calendarSearch(query);
  return getTradingJson(search ? `/v2/calendar?${search}` : "/v2/calendar");
}
