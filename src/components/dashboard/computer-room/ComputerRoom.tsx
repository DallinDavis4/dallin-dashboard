"use client";

/* eslint-disable @next/next/no-img-element -- fallback art, shown as is */
import { useEffect, useRef, useState } from "react";
import type { ComputerRoom as Room, CrewMember } from "./scene";

/**
 * The 3D computer room on the command deck, drawn with three.js once the page is in the browser. It pauses while scrolled away or in a
 * background tab, holds still for reduced motion, runs lighter on phones and tablets, and shows `fallback` art if the browser can't
 * draw 3D.
 */
export function ComputerRoom({ crew, fallback }: { crew: CrewMember[]; fallback: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roomRef = useRef<Room | null>(null);
  const crewRef = useRef(crew);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    (async () => {
      try {
        const wrap = wrapRef.current;
        const canvas = canvasRef.current;
        if (!wrap || !canvas) return;
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        // phones and tablets get a lighter room: no shadows, fewer pixels, about 30 frames a second
        const lite = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
        await document.fonts?.ready;
        const { createComputerRoom } = await import("./scene");
        if (cancelled) return;
        const room = createComputerRoom(canvas, { reducedMotion, lite, fontFamily: displayFont() });
        roomRef.current = room;
        const rect = wrap.getBoundingClientRect();
        room.resize(rect.width, rect.height);
        room.setCrew(crewRef.current);

        let onScreen = true;
        const sync = () => (onScreen && document.visibilityState === "visible" ? room.start() : room.stop());
        const resize = new ResizeObserver(([e]) => room.resize(e.contentRect.width, e.contentRect.height));
        resize.observe(wrap);
        const seen = new IntersectionObserver(([e]) => {
          onScreen = e.isIntersecting;
          sync();
        });
        seen.observe(wrap);
        document.addEventListener("visibilitychange", sync);
        // a little parallax as the pointer moves over the room
        const move = (e: PointerEvent) => {
          const r = wrap.getBoundingClientRect();
          room.pointer(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
        };
        const leave = () => room.pointer(0, 0);
        if (!lite) {
          wrap.addEventListener("pointermove", move);
          wrap.addEventListener("pointerleave", leave);
        }
        sync();
        cleanup = () => {
          wrap.removeEventListener("pointermove", move);
          wrap.removeEventListener("pointerleave", leave);
          resize.disconnect();
          seen.disconnect();
          document.removeEventListener("visibilitychange", sync);
          room.dispose();
          roomRef.current = null;
        };
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    crewRef.current = crew;
    roomRef.current?.setCrew(crew);
  }, [crew]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      {failed ? (
        <img src={fallback} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      )}
    </div>
  );
}

/** The dashboard's display font as the browser resolved it, so the room's name tags match the rest of the page. */
function displayFont() {
  const probe = document.createElement("span");
  probe.className = "font-display";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  document.body.appendChild(probe);
  const family = getComputedStyle(probe).fontFamily;
  probe.remove();
  return family;
}
