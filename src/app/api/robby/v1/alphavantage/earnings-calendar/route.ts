import { connection } from "next/server";
import { handleAlphaVantage } from "@/lib/alphavantage/handle";
import { assertRobby, robbyFailure } from "@/lib/robby/http";

export async function GET(req: Request) {
  await connection();
  try {
    assertRobby(req);
    return await handleAlphaVantage(new URL(req.url), "earnings-calendar");
  } catch (error) {
    return robbyFailure(error, { bearer: true });
  }
}
