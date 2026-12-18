import { connection } from "next/server";
import { missingAlpacaMessage, resolveAlpacaSlot } from "@/lib/alpaca-accounts";
import { AlpacaError, getAlpacaBook, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { groupStrategies } from "@/lib/robby/defined-risk";
import { assertRobby, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Read-only book for one Alpaca paper account. Never places an order. $100k stays the default. */
export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    const picked = resolveAlpacaSlot(new URL(req.url).searchParams.get("account"), undefined);
    if (!picked.ok) return robbyJson({ error: picked.error }, 400);
    return await withAlpacaSlot(picked.slot, async () => {
      if (!hasAlpaca()) return robbyJson({ connected: false, account: picked.slot, message: missingAlpacaMessage(picked.slot) });
      const book = await getAlpacaBook();
      return robbyJson({ connected: true, account: picked.slot, ...book, strategies: groupStrategies(book.positions) });
    });
  } catch (error) {
    if (error instanceof AlpacaError) return robbyJson({ error: error.message }, error.status >= 500 ? 502 : 400);
    return robbyFailure(error, { bearer: true });
  }
}
