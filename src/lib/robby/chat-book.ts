import "server-only";
import { missingAlpacaMessage } from "@/lib/alpaca-accounts";
import { AlpacaError, getAlpacaBook, hasAlpaca, withAlpacaSlot } from "@/lib/alpaca";
import { alpacaBookContext, type ChatAlpacaBook, type ChatDesk } from "./chat-context";
import { groupStrategies } from "./defined-risk";
import type { RobbyIdea } from "./types";

/** Read the selected Alpaca paper book for chat. Never places, cancels, or closes an order. */
export async function loadAlpacaChatContext(desk: Extract<ChatDesk, { desk: "alpaca" }>, ideas: RobbyIdea[]): Promise<string> {
  try {
    const book = await withAlpacaSlot(desk.slot, async (): Promise<ChatAlpacaBook> => {
      if (!hasAlpaca()) return { connected: false, message: missingAlpacaMessage(desk.slot) };
      const live = await getAlpacaBook();
      return {
        connected: true,
        mode: live.mode,
        equity: live.equity,
        cash: live.cash,
        buying_power: live.buying_power,
        trading_blocked: live.trading_blocked,
        positions: live.positions,
        orders: live.orders,
        strategies: groupStrategies(live.positions),
      };
    });
    return alpacaBookContext(desk, book, ideas);
  } catch (error) {
    const message = error instanceof AlpacaError ? error.message : "The live Alpaca book could not be read.";
    return alpacaBookContext(desk, { connected: false, message }, ideas);
  }
}
