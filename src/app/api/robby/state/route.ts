import { connection } from "next/server";
import { syncWorkingOrders } from "@/lib/robby/broker";
import { loadState, latestWeekly } from "@/lib/robby/service";
import { requireOwnerRead, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Ideas, approvals, and the latest portfolio snapshot for the signed-in owner. */
export async function GET() {
  await connection();
  try {
    const who = await requireOwnerRead();
    if (who.email) await syncWorkingOrders();
    const state = await loadState();
    return robbyJson({ ...state, weekly: await latestWeekly(who.key) });
  } catch (error) {
    return robbyFailure(error);
  }
}
