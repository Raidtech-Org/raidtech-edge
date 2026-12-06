// Carrousel: the selected cover big in the middle, smaller ones either side. The whole ribbon of covers moves as one:
// it follows the finger while dragging (covers grow toward the middle, shrink away from it), and every move (release,
// arrow, tap on a side cover) is one glide of the ribbon, so covers file past in order however many games it crosses.
// A tap on the middle cover opens it. Name, playtime and Play sit under it and follow the cover in the middle.
import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { pickSelected } from "../viewlogic.ts";
import type { GameView } from "../types.ts";
import { Arrow, Dock, useBox } from "./pager.tsx";
import { Badges, Cover, SessionClock } from "./parts.tsx";
import { carouselLayout, DOCK, dragPlaces, glideMs, releaseTarget, slotAt, stepIndex, TAP_SLOP } from "./stepmath.ts";
import type { ViewProps } from "./types.ts";

interface Drag {
  x: number;
  y: number;
  t: number;
  /** Where the ribbon was when the finger came down (a glide caught mid-way). */
  start: number;
  /** Past the tap slop along the span: the ribbon follows the finger. */
  on: boolean;
}

const easeOut = (u: number) => 1 - (1 - u) ** 3;

export function Carousel({ games, running, calm, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const [, redraw] = useState(0);
  /** Where the ribbon is, in places from the selected game (fractional while dragging or gliding), 0 at rest. */
  const [pull, setPull] = useState(0);
  const pullRef = useRef(0);
  const drag = useRef<Drag | null>(null);
  const swallow = useRef(false);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const sel = pickSelected(games, memory);
  const idx = sel ? games.indexOf(sel) : 0;
  const L = box.w > 0 && box.h > 0 ? carouselLayout(box.w, box.h, box.gap) : null;
  const standing = L?.standing ?? false;
  const spacing = L?.offsets[1] ?? 0;
  const n = games.length;

  const setRibbon = (p: number) => {
    pullRef.current = p;
    setPull(p);
  };
  /** The ribbon has landed `by` places away: that game becomes the selected one and the ribbon is at rest. */
  const land = (by: number) => {
    const g = games[stepIndex(idx, by, n)];
    if (g && g.id !== sel?.id) memory.selected = g.id;
    setRibbon(0);
    redraw((k) => k + 1);
  };
  /** One glide of the whole ribbon from where it is to `to` places (cubic ease-out, at most 400 ms). Calm: at once. */
  const glideTo = (to: number) => {
    cancelAnimationFrame(frame.current);
    const target = Math.max(-idx, Math.min(n - 1 - idx, to));
    const from = pullRef.current;
    if (calm || from === target) return land(target);
    const ms = glideMs(target - from);
    const t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms);
      if (u >= 1) return land(target);
      setRibbon(from + (target - from) * easeOut(u));
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  const along = (e: PointerEvent, d: Drag) => (standing ? e.clientY - d.y : e.clientX - d.x);
  const finish = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.on) {
      // A tap that caught a glide: let the ribbon land where it was going.
      if (d.start !== 0) glideTo(Math.round(d.start));
      return;
    }
    swallow.current = true;
    glideTo(releaseTarget(pullRef.current, d.start, along(e, d), e.timeStamp - d.t, idx, n));
  };
  const handlers = {
    onPointerDown: (e: PointerEvent) => {
      // Arrows and Play are buttons, not the ribbon: quick presses on an arrow add up instead of catching the glide.
      if ((e.target as Element).closest?.(".ep-arrow, .ep-dock")) return;
      // A finger on a moving ribbon catches it where it is.
      cancelAnimationFrame(frame.current);
      drag.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, start: pullRef.current, on: false };
      swallow.current = pullRef.current !== 0;
    },
    onPointerMove: (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const a = along(e, d);
      if (!d.on) {
        const across = standing ? e.clientX - d.x : e.clientY - d.y;
        if (Math.abs(a) > TAP_SLOP && Math.abs(a) >= Math.abs(across)) d.on = true;
        else if (Math.abs(across) > TAP_SLOP) {
          drag.current = null;
          if (d.start !== 0) glideTo(Math.round(d.start));
        }
        if (!d.on) return;
      }
      setRibbon(dragPlaces(a - d.start * spacing, spacing, idx, n));
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onPointerLeave: finish,
    // A drag (or catching a moving ribbon) must not open a game or pick a side cover.
    onClickCapture: (e: MouseEvent) => {
      if (swallow.current) {
        swallow.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };

  if (!sel) return <div class="ep-car" ref={ref} />;
  // The name and Play follow the cover nearest the middle.
  const shown = games[stepIndex(idx, Math.round(pull), n)] ?? sel;
  const slots: JSX.Element[] = [];
  if (L) {
    const span = L.offsets.length - 1;
    const lo = Math.floor(pull) - span - 1;
    const hi = Math.ceil(pull) + span + 1;
    for (let j = lo; j <= hi; j++) {
      const g = games[idx + j];
      if (!g) continue;
      const t = j - pull;
      const s = slotAt(L, t);
      const k = Math.abs(Math.round(t));
      const isRun = running?.id === g.id;
      const onStage = s.alpha > 0.01;
      slots.push(
        <div
          key={g.id}
          class={`ep-slot${onStage ? "" : " away"}${isRun ? " running" : ""}`}
          style={{
            width: `${L.cw}px`,
            height: `${L.ch}px`,
            transform: `translate(${s.x - L.cw / 2}px, ${s.y - L.ch / 2}px) scale(${s.scale})`,
            opacity: s.alpha,
            zIndex: 10 - k,
          }}
        >
          <button
            class="ep-slot-btn ep-press ep-in"
            style={{ "--i": Math.abs(j) }}
            tabIndex={onStage ? 0 : -1}
            aria-label={g.name}
            onClick={() => (j === 0 ? open(g.id) : glideTo(j))}
          >
            <span class="ep-cover">
              <Cover game={g} />
              <Badges game={g} />
              {isRun && (
                <span class="ep-playing">
                  <i class="ep-dot" />
                  {tr("Playing", "En jeu")} · <SessionClock since={running?.since ?? 0} />
                </span>
              )}
            </span>
          </button>
        </div>,
      );
    }
  }
  return (
    <div class={`ep-car${standing ? " standing" : ""}`} ref={ref} style={{ "--dock": `${DOCK}px` }} {...handlers}>
      {slots}
      {L && (
        <>
          <Arrow dir="prev" at={L.prev} standing={standing} disabled={idx <= 0} onClick={() => glideTo(Math.round(pullRef.current) - 1)} />
          <Arrow dir="next" at={L.next} standing={standing} disabled={idx >= n - 1} onClick={() => glideTo(Math.round(pullRef.current) + 1)} />
          <Dock game={shown} running={running?.id === shown.id} since={running?.since ?? 0} busy={busy} onPlay={() => play(shown as GameView)} />
        </>
      )}
    </div>
  );
}
