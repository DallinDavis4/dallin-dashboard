"use client";

import { optionTicket } from "@/lib/robby/option-order";
import type { RobbyIdea } from "@/lib/robby/types";
import { previewOption, stage } from "@/lib/trading-client";

/** Pre-fills the confirm sheet with the idea's option order. Nothing is sent until Dallin taps Confirm there. */
export async function stageOptionIdea(idea: RobbyIdea): Promise<void> {
  const ticket = optionTicket(idea);
  if (!ticket || ticket.side !== "buy") throw new Error("This idea is not a buy-to-open option.");
  const preview = await previewOption({ asset: "option", symbol: ticket.symbol, side: "buy", qty: ticket.qty, limit_price: ticket.limit_price });
  stage({ kind: "option", preview, label: ticket.label });
}
