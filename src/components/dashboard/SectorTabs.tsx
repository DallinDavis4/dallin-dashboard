"use client";

import { Bot } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Card } from "@/lib/types";
import { cn } from "@/lib/utils";
import { sectorAlerts, sectorCount, sectorNames } from "./sectors";

/**
 * Phone-only sector switcher: a strip of tabs that sticks to the top of the screen while you scroll, so switching sector never means
 * scrolling to the bottom. The last button jumps to the crew list and the Tokens / Sign out links at the bottom of the page.
 */
export function SectorTabs({
  cards,
  active,
  onSelect,
  crewTarget,
}: {
  cards: Card[];
  active: string | null;
  onSelect: (s: string | null) => void;
  /** id of the element that holds the crew list. */
  crewTarget: string;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);
  const sections = sectorNames(cards);

  useEffect(() => {
    const el = sentinel.current;
    const bar = navRef.current;
    if (!el || !bar) return;
    // the strip sticks below the notch, so count it as stuck once the marker passes that line
    const offset = Math.ceil(parseFloat(getComputedStyle(bar).top) || 0) + 6;
    const seen = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), { rootMargin: `-${offset}px 0px 0px 0px` });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // keep the picked tab in view when the strip scrolls sideways (also when Jarvis switches sector)
  useEffect(() => {
    const btn = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const box = strip.current;
    if (!btn || !box) return;
    const left = btn.offsetLeft - (box.clientWidth - btn.offsetWidth) / 2;
    box.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [active, sections.length]);

  const pick = (s: string | null) => {
    onSelect(s);
    // once the strip has stuck, a new sector starts at its top rather than wherever the old one was scrolled to
    if (stuck && sentinel.current) {
      const offset = navRef.current ? parseFloat(getComputedStyle(navRef.current).top) || 0 : 0;
      const top = sentinel.current.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top, behavior: "auto" });
    }
  };

  return (
    <>
      {/* zero-height marker: once it scrolls off the top, the strip has stuck (the negative margin cancels the column gap) */}
      <div ref={sentinel} aria-hidden className="-mb-3 h-0 sm:-mb-4 md:hidden" />
      <nav
        ref={navRef}
        aria-label="Sectors"
        className={cn(
          // sticks just below the notch; once stuck, a backdrop (stretched up over the notch) keeps cards from showing through
          "sticky top-[env(safe-area-inset-top)] z-30 -mx-3 -my-1.5 px-3 py-1.5 transition-[background-color,box-shadow] sm:-mx-4 sm:px-4 md:hidden",
          "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:transition-colors",
          stuck
            ? "bg-[rgba(4,6,14,0.86)] shadow-[0_10px_24px_-14px_rgba(0,0,0,0.9)] backdrop-blur-xl before:bg-[rgba(4,6,14,0.86)]"
            : "bg-transparent",
        )}
      >
        <div className="glass-pill-track flex items-center !gap-1 !rounded-2xl !p-1">
          <div ref={strip} className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-x-contain">
            {[null, ...sections].map((s) => {
              const isActive = active === s;
              const n = s ? sectorAlerts(cards, s) : 0;
              return (
                <button
                  key={s ?? "__all"}
                  type="button"
                  onClick={() => pick(s)}
                  aria-pressed={isActive}
                  className={cn(
                    "flex min-h-10 shrink-0 items-center gap-2 rounded-xl border px-3 transition-colors",
                    isActive ? "border-cyan/50 bg-cyan/10 text-ink" : "border-transparent text-ink-dim active:bg-white/[0.05]",
                  )}
                >
                  <span className="font-display text-[10.5px] tracking-[0.16em] uppercase">{s ?? "All"}</span>
                  <span className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-ink-faint">
                    {n > 0 && <span className="size-1.5 rounded-full bg-amber" aria-label={`${n} need attention`} />}
                    {sectorCount(cards, s)}
                  </span>
                </button>
              );
            })}
          </div>
          <a
            href={`#${crewTarget}`}
            className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 text-ink-dim active:bg-white/[0.05]"
            aria-label="Crew, tokens and sign out"
            title="Crew, tokens and sign out"
          >
            <Bot className="size-4" aria-hidden />
          </a>
        </div>
      </nav>
    </>
  );
}
