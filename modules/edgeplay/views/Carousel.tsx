// Carrousel: the selected cover big in the middle, smaller ones either side; arrows move one game, a swipe as many as
// it travelled (a flick goes further), a tap on a
// side cover brings it to the middle, a tap on the middle one opens it. Name, playtime and Play sit under it.
import type { JSX } from "preact";
import { useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { pickSelected } from "../viewlogic.ts";
import type { GameView } from "../types.ts";
import { Arrow, Dock, useBox, useSwipe } from "./pager.tsx";
import { Badges, Cover, SessionClock } from "./parts.tsx";
import { carouselLayout, DOCK, stepIndex } from "./stepmath.ts";
import type { ViewProps } from "./types.ts";

export function Carousel({ games, running, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const [, redraw] = useState(0);
  const sel = pickSelected(games, memory);
  const idx = sel ? games.indexOf(sel) : 0;
  const L = box.w > 0 && box.h > 0 ? carouselLayout(box.w, box.h, box.gap) : null;

  const go = (i: number) => {
    const g = games[stepIndex(i, 0, games.length)];
    if (g && g.id !== sel?.id) {
      memory.selected = g.id;
      redraw((n) => n + 1);
    }
  };
  // One swipe can travel far: a game per neighbour-spacing the finger moved, more when flicked.
  const swipe = useSwipe(L?.standing ?? false, (by) => go(stepIndex(idx, by, games.length)), L?.offsets[1] ?? 0);

  if (!sel) return <div class="ep-car" ref={ref} />;
  const slots: JSX.Element[] = [];
  if (L) {
    const span = L.offsets.length - 1;
    for (let j = -span; j <= span; j++) {
      const g = games[idx + j];
      if (!g) continue;
      const s = L.slot(j);
      const isRun = running?.id === g.id;
      slots.push(
        <div
          key={g.id}
          class={`ep-slot${s.visible ? "" : " away"}${isRun ? " running" : ""}${j === 0 ? " mid" : ""}`}
          style={{
            width: `${L.cw}px`,
            height: `${L.ch}px`,
            transform: `translate(${s.x - L.cw / 2}px, ${s.y - L.ch / 2}px) scale(${s.scale})`,
            opacity: s.visible ? (j === 0 ? 1 : Math.abs(j) === 1 ? 0.92 : 0.6) : 0,
            zIndex: 10 - Math.abs(j),
          }}
        >
          <button
            class="ep-slot-btn ep-press ep-in"
            style={{ "--i": Math.abs(j) }}
            tabIndex={s.visible ? 0 : -1}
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
    <div class={`ep-car${L?.standing ? " standing" : ""}`} ref={ref} style={{ "--dock": `${DOCK}px` }} {...swipe}>
      {slots}
      {L && (
        <>
          <Arrow dir="prev" at={L.prev} standing={L.standing} disabled={idx <= 0} onClick={() => go(idx - 1)} />
          <Arrow dir="next" at={L.next} standing={L.standing} disabled={idx >= games.length - 1} onClick={() => go(idx + 1)} />
          <Dock game={sel} running={running?.id === sel.id} since={running?.since ?? 0} busy={busy} onPlay={() => play(sel as GameView)} />
        </>
      )}
    </div>
  );
}
