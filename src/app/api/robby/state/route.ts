import { connection } from "next/server";
import { syncWorkingOrders } from "@/lib/robby/broker";
import { loadState } from "@/lib/robby/service";
import { requireOwnerRead, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Ideas, approvals, and the latest portfolio snapshot for the signed-in owner. */
export async function GET() {
  await connection();
  try {
    const who = await requireOwnerRead();
    if (who.email) await syncWorkingOrders();
    return robbyJson(await loadState());
  } catch (error) {
    return robbyFailure(error);
  }
}
