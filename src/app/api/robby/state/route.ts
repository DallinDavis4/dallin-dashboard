import { connection } from "next/server";
import { syncWorkingOrders } from "@/lib/robby/broker";
import { weeklyForTab } from "@/lib/robby/message-target";
import { listOwnerMessages, loadState } from "@/lib/robby/service";
import { requireOwnerRead, robbyFailure, robbyJson } from "@/lib/robby/http";

/** Ideas, approvals, and the latest portfolio snapshot for the signed-in owner. */
export async function GET() {
  await connection();
  try {
    const who = await requireOwnerRead();
    if (who.email) await syncWorkingOrders();
    const state = await loadState();
    const lines = await listOwnerMessages(who.key);
    return robbyJson({
      ...state,
      weekly: weeklyForTab(lines, { lane: "paper", paperAccount: "alpaca_paper" }),
      notes: lines.filter((line) => line.account != null || line.kind === "weekly_recap"),
    });
  } catch (error) {
    return robbyFailure(error);
  }
}
