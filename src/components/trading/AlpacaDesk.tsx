"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SLOT_LABEL, withAccountQuery, type AlpacaSlot } from "@/lib/alpaca-accounts";
import {
  MIX_SLEEVE_LABEL,
  WATCHLIST_SLEEVE_LABEL,
  WATCHLIST_SLEEVES,
  WATCHLIST_STATUSES,
  type AlpacaDesk as DeskState,
  type MixSleeve,
  type WatchlistEntry,
  type WatchlistSleeve,
  type WatchlistStatus,
} from "@/lib/robby/desk";
import { cn } from "@/lib/utils";

const SLEEVE_TONE: Record<MixSleeve, string> = {
  core: "bg-cyan",
  unicorn: "bg-violet",
  options: "bg-amber",
  day: "bg-green",
};

type SortKey = "ticker" | "sleeve_fit" | "status" | "source" | "added_at" | "last_reviewed" | "distance_to_trigger";

function pct(weight: number): string {
  return `${(weight * 100).toFixed(1)}%`;
}

function drift(actual: number, target: number): string {
  const delta = (actual - target) * 100;
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return `${sign}${Math.abs(delta).toFixed(1)} pp`;
}

function day(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function price(value: number | null): string {
  if (value == null) return "—";
  return value.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });
}

function distance(value: number | null): string {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(1)}%`;
}

/** Sleeve mix and the shared research watchlist. Shown only on the Alpaca tab. */
export function AlpacaDesk({ slot }: { slot: AlpacaSlot }) {
  const [desk, setDesk] = useState<DeskState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sleeveFilter, setSleeveFilter] = useState<WatchlistSleeve | "all">("all");
  const [statusFilter, setStatusFilter] = useState<WatchlistStatus | "all">("all");
  const [sortKey, setSortKey] = useState<SortKey>("ticker");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const load = useCallback(async () => {
    try {
      const res = await fetch(withAccountQuery("/api/robby/desk", slot), { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as DeskState & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Desk failed (${res.status})`);
      setDesk(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [slot]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), 20_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const rows = useMemo(() => {
    const entries = desk?.watchlist?.entries ?? [];
    const filtered = entries.filter((entry) => {
      if (sleeveFilter !== "all" && entry.sleeve_fit !== sleeveFilter) return false;
      if (statusFilter !== "all" && entry.status !== statusFilter) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => compare(a, b, sortKey) * dir);
  }, [desk, sleeveFilter, statusFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((value) => (value === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "ticker" || key === "sleeve_fit" || key === "status" || key === "source" ? "asc" : "desc");
    }
  };

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-red">{error}</p>}
      <SleeveMix slot={slot} desk={desk} />
      <Watchlist
        desk={desk}
        rows={rows}
        sleeveFilter={sleeveFilter}
        statusFilter={statusFilter}
        sortKey={sortKey}
        sortDir={sortDir}
        onSleeve={setSleeveFilter}
        onStatus={setStatusFilter}
        onSort={toggleSort}
      />
    </div>
  );
}

function SleeveMix({ slot, desk }: { slot: AlpacaSlot; desk: DeskState | null }) {
  const mix = desk?.sleeves ?? null;
  return (
    <section className="glass hud space-y-3 p-3 sm:p-4" aria-label="Sleeve mix">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="label">Sleeve mix</span>
        <span className="font-mono text-[11px] text-ink-dim">{SLOT_LABEL[slot]} paper book</span>
        {mix ? <span className="ml-auto font-mono text-[11px] text-ink-faint">as of {day(mix.as_of)}</span> : null}
      </div>
      {desk == null ? (
        <span className="label animate-pulse">Loading sleeve mix…</span>
      ) : !desk.sleeves_ready ? (
        <p className="text-sm text-ink-dim">Sleeve mix storage is not ready yet. Apply the watchlist migration, then reload.</p>
      ) : !mix ? (
        <p className="text-sm text-ink-dim">Robby has not posted a sleeve mix for the {SLOT_LABEL[slot]} book yet.</p>
      ) : (
        <>
          <div className="flex h-3 overflow-hidden rounded-full bg-white/5" role="img" aria-label="Actual sleeve weights">
            {mix.sleeves.map((row) => (
              <div
                key={row.sleeve}
                className={cn("h-full", SLEEVE_TONE[row.sleeve])}
                style={{ width: `${Math.max(row.actual, 0) * 100}%` }}
                title={`${MIX_SLEEVE_LABEL[row.sleeve]} ${pct(row.actual)}`}
              />
            ))}
          </div>
          <table className="w-full text-left text-[12px]">
            <thead className="text-ink-faint">
              <tr>
                <th className="pb-1 pr-2 font-medium">Sleeve</th>
                <th className="pb-1 pr-2 font-medium">Actual</th>
                <th className="pb-1 pr-2 font-medium">Target</th>
                <th className="pb-1 font-medium">Drift</th>
              </tr>
            </thead>
            <tbody>
              {mix.sleeves.map((row) => (
                <tr key={row.sleeve} className="border-t border-edge/50">
                  <td className="py-1.5 pr-2">
                    <span className={cn("mr-2 inline-block size-2 rounded-full", SLEEVE_TONE[row.sleeve])} aria-hidden />
                    {MIX_SLEEVE_LABEL[row.sleeve]}
                  </td>
                  <td className="py-1.5 pr-2 font-mono tabular-nums">{pct(row.actual)}</td>
                  <td className="py-1.5 pr-2 font-mono tabular-nums text-ink-dim">{pct(row.target)}</td>
                  <td className={cn("py-1.5 font-mono tabular-nums", Math.abs(row.actual - row.target) < 0.015 ? "text-ink-dim" : "text-amber")}>
                    {drift(row.actual, row.target)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {mix.note ? <p className="text-sm text-ink-dim">{mix.note}</p> : null}
        </>
      )}
    </section>
  );
}

function Watchlist({
  desk,
  rows,
  sleeveFilter,
  statusFilter,
  sortKey,
  sortDir,
  onSleeve,
  onStatus,
  onSort,
}: {
  desk: DeskState | null;
  rows: WatchlistEntry[];
  sleeveFilter: WatchlistSleeve | "all";
  statusFilter: WatchlistStatus | "all";
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSleeve: (value: WatchlistSleeve | "all") => void;
  onStatus: (value: WatchlistStatus | "all") => void;
  onSort: (key: SortKey) => void;
}) {
  const total = desk?.watchlist?.entries.length ?? 0;
  return (
    <section className="glass hud space-y-3 p-3 sm:p-4" aria-label="Research watchlist">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="label">Research watchlist</span>
        <span className="font-mono text-[11px] text-ink-dim">Shared across both paper books</span>
        {desk?.watchlist ? <span className="ml-auto font-mono text-[11px] text-ink-faint">{total} names</span> : null}
      </div>
      {desk == null ? (
        <span className="label animate-pulse">Loading watchlist…</span>
      ) : !desk.watchlist_ready ? (
        <p className="text-sm text-ink-dim">Watchlist storage is not ready yet. Apply the watchlist migration, then reload.</p>
      ) : !desk.watchlist ? (
        <p className="text-sm text-ink-dim">Robby has not posted a research watchlist yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <FilterSelect
              label="Sleeve"
              value={sleeveFilter}
              onChange={(value) => onSleeve(value as WatchlistSleeve | "all")}
              options={[{ id: "all", label: "All sleeves" }, ...WATCHLIST_SLEEVES.map((id) => ({ id, label: WATCHLIST_SLEEVE_LABEL[id] }))]}
            />
            <FilterSelect
              label="Status"
              value={statusFilter}
              onChange={(value) => onStatus(value as WatchlistStatus | "all")}
              options={[{ id: "all", label: "All statuses" }, ...WATCHLIST_STATUSES.map((id) => ({ id, label: id }))]}
            />
            {/* the table's column headers sort on a wide screen; a phone gets this menu instead */}
            <div className="md:hidden">
              <FilterSelect
                label="Sort"
                value={sortKey}
                onChange={(value) => onSort(value as SortKey)}
                options={SORT_OPTIONS}
              />
            </div>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-ink-faint">No names match these filters.</p>
          ) : (
            <>
            <ul className="space-y-2 md:hidden" aria-label="Watchlist names">
              {rows.map((entry) => (
                <WatchRow key={entry.ticker} entry={entry} />
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[68rem] border-separate border-spacing-0 text-left text-[12px]">
                <thead className="text-ink-faint">
                  <tr>
                    <SortHead label="Ticker" active={sortKey === "ticker"} dir={sortDir} onClick={() => onSort("ticker")} />
                    <SortHead label="Sleeve" active={sortKey === "sleeve_fit"} dir={sortDir} onClick={() => onSort("sleeve_fit")} />
                    <SortHead label="Status" active={sortKey === "status"} dir={sortDir} onClick={() => onSort("status")} />
                    <SortHead label="Source" active={sortKey === "source"} dir={sortDir} onClick={() => onSort("source")} />
                    <th className="px-2 pb-1 font-medium whitespace-nowrap">Thesis</th>
                    <th className="px-2 pb-1 font-medium whitespace-nowrap">Buy trigger</th>
                    <th className="px-2 pb-1 font-medium whitespace-nowrap">Kill</th>
                    <th className="px-2 pb-1 font-medium whitespace-nowrap">Catalyst</th>
                    <SortHead label="Added" active={sortKey === "added_at"} dir={sortDir} onClick={() => onSort("added_at")} />
                    <SortHead label="Reviewed" active={sortKey === "last_reviewed"} dir={sortDir} onClick={() => onSort("last_reviewed")} />
                    <th className="px-2 pb-1 font-medium whitespace-nowrap">Price</th>
                    <SortHead label="To trigger" active={sortKey === "distance_to_trigger"} dir={sortDir} onClick={() => onSort("distance_to_trigger")} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((entry) => (
                    <tr key={entry.ticker} className="align-top">
                      <td className="border-t border-edge/50 px-2 py-2 font-mono whitespace-nowrap text-ink">{entry.ticker}</td>
                      <td className="border-t border-edge/50 px-2 py-2 whitespace-nowrap">{WATCHLIST_SLEEVE_LABEL[entry.sleeve_fit]}</td>
                      <td className="border-t border-edge/50 px-2 py-2 capitalize whitespace-nowrap">{entry.status}</td>
                      <td className="border-t border-edge/50 px-2 py-2 font-mono text-[11px] whitespace-nowrap text-ink-dim">{entry.source}</td>
                      <td className="max-w-[14rem] border-t border-edge/50 px-2 py-2 text-ink-dim">{entry.thesis}</td>
                      <td className="max-w-[11rem] border-t border-edge/50 px-2 py-2 text-ink-dim">{entry.buy_trigger}</td>
                      <td className="max-w-[11rem] border-t border-edge/50 px-2 py-2 text-ink-dim">{entry.kill_signal}</td>
                      <td className="border-t border-edge/50 px-2 py-2 text-ink-dim">
                        {entry.catalyst ? (
                          <>
                            {entry.catalyst}
                            {entry.catalyst_date ? <span className="block whitespace-nowrap font-mono text-[11px] text-ink-faint">{entry.catalyst_date}</span> : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="border-t border-edge/50 px-2 py-2 font-mono text-[11px] whitespace-nowrap">{day(entry.added_at)}</td>
                      <td className="border-t border-edge/50 px-2 py-2 font-mono text-[11px] whitespace-nowrap">{day(entry.last_reviewed)}</td>
                      <td className="border-t border-edge/50 px-2 py-2 font-mono tabular-nums whitespace-nowrap">{price(entry.current_price)}</td>
                      <td className="border-t border-edge/50 px-2 py-2 font-mono tabular-nums whitespace-nowrap">{distance(entry.distance_to_trigger)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

const SORT_OPTIONS: { id: SortKey; label: string }[] = [
  { id: "ticker", label: "Ticker" },
  { id: "distance_to_trigger", label: "To trigger" },
  { id: "status", label: "Status" },
  { id: "sleeve_fit", label: "Sleeve" },
  { id: "last_reviewed", label: "Reviewed" },
  { id: "added_at", label: "Added" },
  { id: "source", label: "Source" },
];

/** One watchlist name as a stacked row, for a phone. Tap to see the buy trigger, kill signal and dates. */
function WatchRow({ entry }: { entry: WatchlistEntry }) {
  return (
    <li className="rounded-xl border border-white/10 bg-black/20">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-col gap-1 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
          <span className="flex items-baseline gap-2">
            <span className="font-mono text-sm text-ink">{entry.ticker}</span>
            <span className="label !text-[9px]">{WATCHLIST_SLEEVE_LABEL[entry.sleeve_fit]}</span>
            <span className="label !text-[9px] capitalize">· {entry.status}</span>
            <span className="ml-auto font-mono text-[12px] tabular-nums text-ink">{price(entry.current_price)}</span>
          </span>
          <span className="flex items-start gap-2">
            <span className="line-clamp-2 flex-1 text-[12px] leading-snug text-ink-dim group-open:line-clamp-none">{entry.thesis}</span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-faint" title="Distance to buy trigger">
              {distance(entry.distance_to_trigger)}
            </span>
          </span>
        </summary>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border-t border-edge/50 px-3 py-2.5 text-[12px]">
          <dt className="label !text-[9px]">Buy trigger</dt>
          <dd className="text-ink-dim">{entry.buy_trigger}</dd>
          <dt className="label !text-[9px]">Kill</dt>
          <dd className="text-ink-dim">{entry.kill_signal}</dd>
          <dt className="label !text-[9px]">Catalyst</dt>
          <dd className="text-ink-dim">
            {entry.catalyst ? `${entry.catalyst}${entry.catalyst_date ? ` · ${entry.catalyst_date}` : ""}` : "—"}
          </dd>
          <dt className="label !text-[9px]">Source</dt>
          <dd className="font-mono text-[11px] text-ink-dim">{entry.source}</dd>
          <dt className="label !text-[9px]">Added</dt>
          <dd className="font-mono text-[11px] text-ink-dim">
            {day(entry.added_at)} · reviewed {day(entry.last_reviewed)}
          </dd>
        </dl>
      </details>
    </li>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[12px] text-ink-dim">
      <span className="label">{label}</span>
      <select
        className="rounded-md border border-edge bg-transparent px-2 py-1 text-ink"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id} className="bg-space text-ink">
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SortHead({ label, active, dir, onClick }: { label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void }) {
  return (
    <th className="px-2 pb-1 font-medium whitespace-nowrap">
      <button type="button" className={cn("hover:text-ink", active && "text-cyan")} onClick={onClick}>
        {label}
        {active ? (dir === "asc" ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );
}

function compare(a: WatchlistEntry, b: WatchlistEntry, key: SortKey): number {
  if (key === "distance_to_trigger") {
    const left = a.distance_to_trigger ?? Number.POSITIVE_INFINITY;
    const right = b.distance_to_trigger ?? Number.POSITIVE_INFINITY;
    return left - right;
  }
  return String(a[key]).localeCompare(String(b[key]));
}
