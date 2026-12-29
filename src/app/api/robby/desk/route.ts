import { connection } from "next/server";
import { parseDeskAccount } from "@/lib/robby/desk-schema";
import { readSleeveMix, readWatchlist } from "@/lib/robby/desk-store";
import { requireOwnerRead, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Watchlist and sleeve mix for the signed-in owner. Alpaca tab only. */
export async function GET(req: Request) {
  await connection();
  try {
    await requireOwnerRead();
    const picked = parseDeskAccount(new URL(req.url).searchParams.get("account"));
    if (!picked.ok) return robbyJson({ error: picked.error }, 400);
    const [watchlist, sleeves] = await Promise.all([readWatchlist(), readSleeveMix(picked.slot)]);
    return robbyJson({
      account: picked.slot,
      watchlist: watchlist.snapshot,
      sleeves: sleeves.snapshot,
      watchlist_ready: watchlist.ready,
      sleeves_ready: sleeves.ready,
    });
  } catch (error) {
    return robbyFailure(error);
  }
}
