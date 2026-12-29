import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { parseWatchlist } from "@/lib/robby/desk-schema";
import { readWatchlist, writeWatchlist } from "@/lib/robby/desk-store";
import { assertRobby, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Shared research watchlist for both Alpaca paper books. Replace-all on PUT. */
export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    const { snapshot, ready } = await readWatchlist();
    if (!ready) {
      throw new RobbyError(
        "Apply supabase/migrations/20261229230000_robby_watchlist_sleeves.sql before using the watchlist or sleeve mix. Deploy does not apply it.",
        409,
      );
    }
    return robbyJson({ watchlist: snapshot });
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}

export async function PUT(req: Request) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const parsed = parseWatchlist(await readJson(req, 256_000));
    if (!parsed.ok) throw new RobbyError(parsed.error, 400, parsed.issues);
    const watchlist = await writeWatchlist(parsed.value);
    return robbyJson({ watchlist });
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}

/** Same replace-all write as PUT, for callers that only post. */
export async function POST(req: Request) {
  return PUT(req);
}
