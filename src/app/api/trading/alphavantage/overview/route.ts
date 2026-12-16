import { connection } from "next/server";
import { handleAlphaVantage } from "@/lib/alphavantage/handle";
import { failure, guard } from "@/lib/trading-route";

/** Owner session. Reads the Alpha Vantage cache and never places an order. */
export async function GET(req: Request) {
  await connection();
  const denied = await guard(req, false);
  if (denied) return denied;
  try {
    return await handleAlphaVantage(new URL(req.url), "overview");
  } catch (error) {
    return failure(error, "alphavantage");
  }
}
