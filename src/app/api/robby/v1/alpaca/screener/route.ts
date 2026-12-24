import { connection } from "next/server";
import { missingAlpacaMessage, resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { AlpacaError, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { getScreener } from "@/lib/robby/alpaca-market";
import { parseScreenerQuery } from "@/lib/robby/alpaca-market-query";
import { RobbyError } from "@/lib/robby/errors";
import { assertRobby, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Read-only most-actives and market movers. Never places an order. */
export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    const url = new URL(req.url);
    const picked = resolveAlpacaSlot(url.searchParams.get("account"), undefined);
    if (!picked.ok) throw new RobbyError(picked.error, 400);
    const parsed = parseScreenerQuery(url);
    if (!parsed.ok) throw new RobbyError(parsed.error, 400);
    return await withAlpacaSlot(picked.slot, async () => {
      if (!hasAlpaca()) throw new RobbyError(missingAlpacaMessage(picked.slot), 503);
      const screener = await getScreener(parsed.value);
      return robbyJson({ ...screener, fetchedAt: new Date().toISOString() });
    });
  } catch (error) {
    if (error instanceof AlpacaError) return robbyJson({ error: error.message }, error.status >= 500 ? 502 : 400);
    return robbyFailure(error, { bearer: true });
  }
}
