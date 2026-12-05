// Horizon: games orbit a planet; the satellite at the zenith is the selected one (bigger), its name and Play sit on the
// planet under it. Swipe or arrows move along the orbit, a tap on another satellite brings it to the zenith, a tap on
// the selected one opens it. Standing up the orbit runs down the screen with the planet on its left.
import type { JSX } from "preact";
import { useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { pickSelected } from "../viewlogic.ts";
import type { GameView } from "../types.ts";
import { Arrow, Dock, useBox, useSwipe } from "./pager.tsx";
import { Badges, Cover, SessionClock, tint } from "./parts.tsx";
import { horizonLayout, stepIndex } from "./stepmath.ts";
import type { ViewProps } from "./types.ts";

/** The planet: a circle concentric with the orbit, drawn as an arc so its (huge) radius costs nothing. */
function Planet({ w, h, cx, cy, r, standing, hue }: { w: number; h: number; cx: number; cy: number; r: number; standing: boolean; hue: number }) {
  if (!(r > 0)) return null;
  // Where the circle meets the stage's two ends along the span.
  const half = (standing ? h : w) / 2;
  const edge = Math.sqrt(Math.max(0, r * r - half * half));
  const arc = standing ? `M${cx + edge} 0A${r} ${r} 0 0 1 ${cx + edge} ${h}` : `M0 ${cy - edge}A${r} ${r} 0 0 1 ${w} ${cy - edge}`;
  const d = standing ? `${arc}L0 ${h}L0 0Z` : `${arc}L${w} ${h}L0 ${h}Z`;
  return (
    <svg class="ep-planet" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      <defs>
        <linearGradient id="ep-planet-g" x1={standing ? 1 : 0} y1="0" x2={standing ? 0 : 0} y2={standing ? 0 : 1}>
          <stop offset="0" stop-color={`hsl(${hue} 42% 30%)`} />
          <stop offset="1" stop-color={`hsl(${hue} 48% 9%)`} />
        </linearGradient>
      </defs>
      <path d={d} fill="url(#ep-planet-g)" />
      <path d={arc} fill="none" stroke={`hsl(${hue} 60% 62% / 0.55)`} stroke-width="2" />
    </svg>
  );
}

export function Horizon({ games, running, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const [, redraw] = useState(0);
  const sel = pickSelected(games, memory);
  const idx = sel ? games.indexOf(sel) : 0;
  const L = box.w > 0 && box.h > 0 ? horizonLayout(box.w, box.h, box.gap) : null;

  const go = (i: number) => {
    const g = games[stepIndex(i, 0, games.length)];
    if (g && g.id !== sel?.id) {
      memory.selected = g.id;
      redraw((n) => n + 1);
    }
  };
  const swipe = useSwipe(L?.standing ?? false, (dir) => go(stepIndex(idx, dir, games.length)));

  if (!sel) return <div class="ep-hz" ref={ref} />;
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
            opacity: s.visible ? 1 : 0,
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
  // The dock sits on the planet: under the zenith lying, to its left standing, in the same place whichever game is picked.
  const dockStyle: Record<string, string> | undefined = L
    ? L.standing
      ? { top: "50%", left: "0", width: `${L.dock}px`, transform: "translateY(-50%)" }
      : { bottom: "0", left: `${box.w / 2 - Math.min(box.w - 24, 520) / 2}px`, width: `${Math.min(box.w - 24, 520)}px`, height: `${L.dock}px` }
    : undefined;
  return (
    <div class={`ep-hz${L?.standing ? " standing" : ""}`} ref={ref} {...swipe}>
      {L && <Planet w={box.w} h={box.h} cx={L.cx} cy={L.cy} r={L.planetR} standing={L.standing} hue={tint(sel.name)} />}
      {slots}
      {L && (
        <>
          <Arrow dir="prev" at={L.prev} standing={L.standing} disabled={idx <= 0} onClick={() => go(idx - 1)} />
          <Arrow dir="next" at={L.next} standing={L.standing} disabled={idx >= games.length - 1} onClick={() => go(idx + 1)} />
          <Dock game={sel} running={running?.id === sel.id} since={running?.since ?? 0} busy={busy} onPlay={() => play(sel as GameView)} class="on-planet" style={dockStyle} />
        </>
      )}
    </div>
  );
}
