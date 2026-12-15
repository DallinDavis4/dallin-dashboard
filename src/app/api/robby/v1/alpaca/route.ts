import { connection } from "next/server";
import { AlpacaError, getAlpacaBook, hasAlpaca } from "@/lib/alpaca";
import { groupStrategies } from "@/lib/robby/defined-risk";
import { assertRobby, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Read-only paper (or live, if ALPACA_ENV is exactly live) book for Robby. Never places an order. */
export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    if (!hasAlpaca()) return robbyJson({ connected: false });
    const book = await getAlpacaBook();
    return robbyJson({ connected: true, ...book, strategies: groupStrategies(book.positions) });
  } catch (error) {
    if (error instanceof AlpacaError) return robbyJson({ error: error.message }, error.status >= 500 ? 502 : 400);
    return robbyFailure(error, { bearer: true });
  }
}
