import { connection } from "next/server";
import { RobbyError } from "@/lib/robby/errors";
import { parseSleeveMix, resolveDeskAccount } from "@/lib/robby/desk-schema";
import { readSleeveMix, writeSleeveMix } from "@/lib/robby/desk-store";
import { assertRobby, readJson, requireJson, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Latest sleeve mix for one Alpaca paper book. Targets come from the payload. */
export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    const picked = resolveDeskAccount(new URL(req.url).searchParams.get("account"), undefined);
    if (!picked.ok) return robbyJson({ error: picked.error }, 400);
    const { snapshot, ready } = await readSleeveMix(picked.slot);
    if (!ready) {
      throw new RobbyError(
        "Apply supabase/migrations/20261229230000_robby_watchlist_sleeves.sql before using the watchlist or sleeve mix. Deploy does not apply it.",
        409,
      );
    }
    return robbyJson({ account: picked.slot, sleeves: snapshot });
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}

export async function PUT(req: Request) {
  await connection();
  try {
    assertRobby(req);
    requireJson(req);
    const body = await readJson(req, 16_000);
    const bodyAccount = body && typeof body === "object" && "account" in body ? (body as { account?: unknown }).account : undefined;
    const picked = resolveDeskAccount(new URL(req.url).searchParams.get("account"), bodyAccount);
    if (!picked.ok) throw new RobbyError(picked.error, 400);
    const parsed = parseSleeveMix(body, picked.slot);
    if (!parsed.ok) throw new RobbyError(parsed.error, 400, parsed.issues);
    const sleeves = await writeSleeveMix(parsed.value);
    return robbyJson({ sleeves });
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}

/** Same replace write as PUT, for callers that only post. */
export async function POST(req: Request) {
  return PUT(req);
}
