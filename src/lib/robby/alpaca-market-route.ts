import { connection } from "next/server";
import { missingAlpacaMessage, resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { AlpacaError, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import type { ParsedQuery } from "@/lib/robby/alpaca-market-query";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, robbyFailure, robbyJson } from "@/lib/robby/http";

/**
 * Shared GET handler for read-only Alpaca market-data proxies.
 * Passes Alpaca's status and message through, including 403 for a feed the plan does not include.
 */
export async function robbyAlpacaMarketGet<T>(
  req: Request,
  parse: (url: URL) => ParsedQuery<T>,
  load: (query: T) => Promise<unknown>,
) {
  await connection();
  try {
    assertRobby(req);
    const url = new URL(req.url);
    const picked = resolveAlpacaSlot(url.searchParams.get("account"), undefined);
    if (!picked.ok) throw new RobbyError(picked.error, 400);
    const parsed = parse(url);
    if (!parsed.ok) throw new RobbyError(parsed.error, 400);
    return await withAlpacaSlot(picked.slot, async () => {
      if (!hasAlpaca()) throw new RobbyError(missingAlpacaMessage(picked.slot), 503);
      return robbyJson(await load(parsed.value));
    });
  } catch (error) {
    if (error instanceof AlpacaError) {
      const status = error.status >= 400 && error.status <= 599 ? error.status : 502;
      return robbyJson({ error: error.message }, status);
    }
    return robbyFailure(error, { bearer: true });
  }
}
