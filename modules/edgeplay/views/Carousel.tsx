// Carrousel: the selected cover big in the middle, smaller ones either side. Dragging moves the covers with the finger
// (they grow toward the middle and shrink away from it); on release they settle on the nearest game, further for a
// flick. Arrows move one game, a tap on a side cover brings it to the middle, a tap on the middle one opens it. Name,
// playtime and Play sit under it.
import type { JSX } from "preact";
import { useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { pickSelected } from "../viewlogic.ts";
import type { GameView } from "../types.ts";
import { Arrow, Dock, useBox } from "./pager.tsx";
import { Badges, Cover, SessionClock } from "./parts.tsx";
import { carouselLayout, DOCK, dragPlaces, slotAt, stepIndex, swipeSteps, TAP_SLOP } from "./stepmath.ts";
import type { ViewProps } from "./types.ts";

interface Drag {
  x: number;
  y: number;
  t: number;
  /** Past the tap slop along the span: the covers follow the finger. */
  on: boolean;
}

export function Carousel({ games, running, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const [, redraw] = useState(0);
  /** How many places the finger has pulled the covers (fractional), 0 at rest. */
  const [pull, setPull] = useState(0);
  const drag = useRef<Drag | null>(null);
  const swallow = useRef(false);
  const sel = pickSelected(games, memory);
  const idx = sel ? games.indexOf(sel) : 0;
  const L = box.w > 0 && box.h > 0 ? carouselLayout(box.w, box.h, box.gap) : null;
  const standing = L?.standing ?? false;
  const spacing = L?.offsets[1] ?? 0;

  const go = (i: number) => {
    const g = games[stepIndex(i, 0, games.length)];
    if (g && g.id !== sel?.id) {
      memory.selected = g.id;
      redraw((n) => n + 1);
    }
  };

  const along = (e: PointerEvent, d: Drag) => (standing ? e.clientY - d.y : e.clientX - d.x);
  /** Release: settle on a game (one per spacing travelled, more for a flick); the covers glide there from where they are. */
  const finish = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    swallow.current = true;
    const by = swipeSteps(e.clientX - d.x, e.clientY - d.y, e.timeStamp - d.t, standing, spacing);
    setPull(0);
    if (by) go(stepIndex(idx, by, games.length));
  };
  const handlers = {
    onPointerDown: (e: PointerEvent) => {
      drag.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, on: false };
      swallow.current = false;
    },
    onPointerMove: (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const a = along(e, d);
      if (!d.on) {
        const across = standing ? e.clientX - d.x : e.clientY - d.y;
        if (Math.abs(a) > TAP_SLOP && Math.abs(a) >= Math.abs(across)) d.on = true;
        else if (Math.abs(across) > TAP_SLOP) drag.current = null;
        if (!d.on) return;
      }
      setPull(dragPlaces(a, spacing, idx, games.length));
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onPointerLeave: finish,
    // A drag must not open a game or pick a side cover.
    onClickCapture: (e: MouseEvent) => {
      if (swallow.current) {
        swallow.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };

  if (!sel) return <div class="ep-car" ref={ref} />;
  // While dragging, the name and Play follow the cover nearest the middle.
  const shown = games[stepIndex(idx, Math.round(pull), games.length)] ?? sel;
  const slots: JSX.Element[] = [];
  if (L) {
    const span = L.offsets.length - 1;
    const extra = Math.ceil(Math.abs(pull)) + 1;
    for (let j = -span - extra; j <= span + extra; j++) {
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
          class={`ep-slot${onStage ? "" : " away"}${isRun ? " running" : ""}${k === 0 ? " mid" : ""}`}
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
            onClick={() => (j === 0 ? open(g.id) : go(idx + j))}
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
    <div class={`ep-car${standing ? " standing" : ""}${pull !== 0 ? " dragging" : ""}`} ref={ref} style={{ "--dock": `${DOCK}px` }} {...handlers}>
      {slots}
      {L && (
        <>
          <Arrow dir="prev" at={L.prev} standing={standing} disabled={idx <= 0} onClick={() => go(idx - 1)} />
          <Arrow dir="next" at={L.next} standing={standing} disabled={idx >= games.length - 1} onClick={() => go(idx + 1)} />
          <Dock game={shown} running={running?.id === shown.id} since={running?.since ?? 0} busy={busy} onPlay={() => play(shown as GameView)} />
        </>
      )}
    </div>
  );
}
