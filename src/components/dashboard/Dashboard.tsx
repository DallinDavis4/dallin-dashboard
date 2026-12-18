"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveDashboard";
import type { MetricReading, Snapshot } from "@/lib/types";
import { CardTile } from "./CardTile";
import { CommandDeck } from "./CommandDeck";
import { HeroDeck, TELEMETRY_ONLY } from "./HeroDeck";
import { SectionRail } from "./SectionRail";
import { Starfield } from "./Starfield";
import { StatusBar } from "./StatusBar";
import { SPACE } from "./space";
import { VoiceDock } from "@/components/voice/VoiceDock";
import { OrderConfirm } from "@/components/trading/OrderConfirm";
import { cn } from "@/lib/utils";
import { MarketLeads } from "@/components/trading/MarketLeads";
import { PaperAccountSwitch } from "@/components/trading/PaperAccountSwitch";
import { TradingPanel } from "@/components/trading/TradingPanel";
import type { AlpacaSlot } from "@/lib/alpaca-accounts";

const RobbyPanel = dynamic(() => import("@/components/trading/RobbyPanel").then((m) => m.RobbyPanel), {
  loading: () => (
    <section className="glass hud p-4" aria-label="Robby">
      <span className="label animate-pulse">Robby…</span>
    </section>
  ),
});

/** Crew members kept in the database but not shown on the dashboard (lowercase names). */
const HIDDEN_AGENTS = new Set(["claude test", "claude-test"]);

const STATUS_ORDER: Record<string, number> = { alert: 0, attention: 1, active: 2, ok: 3, idle: 4, done: 5 };

export function Dashboard({ initial, mode }: { initial: Snapshot; mode: "demo" | "supabase" }) {
  const { state, link, lastSync, changed } = useLiveDashboard(initial, mode);
  const [section, setSection] = useState<string | null>(null);
  const [account, setAccount] = useState<"robinhood" | "alpaca">("robinhood");
  const [paperSlot, setPaperSlot] = useState<AlpacaSlot>("100k");

  const agents = useMemo(() => state.agents.filter((a) => !HIDDEN_AGENTS.has(a.name.trim().toLowerCase())), [state.agents]);

  const series = useMemo(() => {
    const m = new Map<string, MetricReading[]>();
    for (const r of state.metrics) {
      const arr = m.get(r.metric) ?? [];
      arr.push(r);
      m.set(r.metric, arr);
    }
    for (const [k, v] of m) m.set(k, v.slice(-40));
    return m;
  }, [state.metrics]);

  const cards = useMemo(
    () =>
      state.cards
        // The "All" view shows balance and P&L in the telemetry panel, so their cards stay in the Trading sector only.
        .filter((c) => (section ? c.section === section : !TELEMETRY_ONLY.has(c.key)))
        .sort(
          (a, b) =>
            (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
            a.section.localeCompare(b.section) ||
            a.title.localeCompare(b.title),
        ),
    [state.cards, section],
  );

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center"
        style={{ backgroundImage: `linear-gradient(180deg, rgba(2,3,10,0.35), rgba(2,3,10,0.1) 45%, rgba(2,3,10,0.2)), url(${SPACE.backdrop})` }}
      />
      <Starfield />
      <div className="relative z-10 mx-auto flex min-h-dvh max-w-[1680px] xl:h-dvh flex-col gap-4 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] lg:p-5 xl:pb-5">
        <StatusBar agents={agents} link={link} lastSync={lastSync} mode={mode} />
        <div className="grid flex-1 grid-cols-1 xl:min-h-0 gap-4 md:grid-cols-[200px_1fr] xl:grid-cols-[210px_1fr]">
          <div className="order-2 flex flex-col md:order-none [&>nav]:flex-1">
            <SectionRail
              cards={state.cards}
              agents={agents}
              active={section}
              onSelect={setSection}
              canSignOut={mode === "supabase"}
            />
          </div>
          <main className="scrollbar-thin order-1 space-y-4 md:order-none xl:min-h-0 xl:overflow-y-auto xl:pr-1" aria-label="Cards">
            {section === null && <CommandDeck agents={agents} />}
            {section === null && <HeroDeck cards={state.cards} />}
            {section === "Trading" && (
              <div className="space-y-4">
                {account !== "alpaca" && <MarketLeads />}
                <div className="rh-theme space-y-4">
                <div role="tablist" aria-label="Trading account" className="grid max-w-sm grid-cols-2 rounded-full border border-edge bg-[#f4f6f8] p-0.5">
                  {(["robinhood", "alpaca"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={account === t}
                      onClick={() => setAccount(t)}
                      className={cn(
                        "rounded-full px-3 py-2 font-display text-[11px] tracking-[0.25em] transition",
                        account === t ? "bg-white text-ink shadow-sm" : "text-ink-faint hover:text-ink",
                      )}
                    >
                      {t === "robinhood" ? "ROBINHOOD" : "ALPACA"}
                    </button>
                  ))}
                </div>
                <div role="tabpanel" hidden={account !== "robinhood"} className="space-y-4">
                  <RobbyPanel lane="advice" />
                </div>
                <div role="tabpanel" hidden={account !== "alpaca"} className="space-y-4">
                  <PaperAccountSwitch value={paperSlot} onChange={setPaperSlot} />
                  <TradingPanel
                    key={`paper-book-${paperSlot}`}
                    slot={paperSlot}
                    aside={<RobbyPanel key={`paper-ideas-${paperSlot}`} lane="paper" slot={paperSlot} />}
                  />
                </div>
                </div>
                {account === "alpaca" && <MarketLeads />}
              </div>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
              {cards.map((c) => (
                <CardTile
                  key={c.key}
                  card={c}
                  series={typeof c.data?.metric === "string" ? (series.get(c.data.metric) ?? []) : []}
                  flash={changed.cards.has(c.key)}
                />
              ))}
            </div>
            {cards.length === 0 && (
              <div className="glass hud grid h-48 place-items-center text-sm text-ink-faint">
                No cards yet. Agents create them with upsert_card.
              </div>
            )}
          </main>
        </div>
      </div>
      <VoiceDock state={state} onShowSection={setSection} />
      <OrderConfirm />
    </>
  );
}
