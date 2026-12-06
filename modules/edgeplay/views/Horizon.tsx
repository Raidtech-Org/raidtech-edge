// Lever de soleil (view id "horizon"): the selected game rises as a big sun from the horizon, its name, facts and Play
// above it; the other games wait as small half-suns on the horizon (lying: before it on the left, after it on the
// right; standing: the next ones in rows below). Swipe or arrows set the sun and raise the next one (one short rise),
// a tap on a small sun raises it, a tap on the big one opens the sheet.
import type { JSX } from "preact";
import { useRef, useState } from "preact/hooks";
import { pickSelected } from "../viewlogic.ts";
import type { GameView } from "../types.ts";
import { Banner } from "./banner.tsx";
import { Arrow, Dock, useBox, useSwipe } from "./pager.tsx";
import { Badges, tint } from "./parts.tsx";
import { stepIndex } from "./stepmath.ts";
import { DOCK_H, LABEL_H, sunriseLayout } from "./sunmath.ts";
import type { ViewProps } from "./types.ts";

export function Horizon({ games, running, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const [, redraw] = useState(0);
  const sel = pickSelected(games, memory);
  const idx = sel ? games.indexOf(sel) : 0;
  const L = box.w > 0 && box.h > 0 ? sunriseLayout(box.w, box.h, box.gap) : null;

  const go = (i: number) => {
    const g = games[stepIndex(i, 0, games.length)];
    if (g && g.id !== sel?.id) {
      memory.selected = g.id;
      redraw((n) => n + 1);
    }
  };
  const swipe = useSwipe(L?.standing ?? false, (by) => go(stepIndex(idx, by, games.length)), L?.spacing ?? 0);

  if (!sel) return <div class="ep-sun-stage" ref={ref} />;
  const hue = tint(sel.name);
  const suns: JSX.Element[] = [];
  if (L) {
    for (let j = -L.reach.before; j <= L.reach.after; j++) {
      const g = games[idx + j];
      const s = j === 0 ? null : L.slot(j);
      if (!g || !s) continue;
      const isRun = running?.id === g.id;
      suns.push(
        <div
          key={g.id}
          class={`ep-ssun${s.visible ? "" : " away"}${isRun ? " running" : ""}`}
          style={{ width: `${L.d}px`, transform: `translate(${s.x - L.d / 2}px, ${s.y - L.d / 2}px)`, opacity: s.visible ? 1 : 0 }}
        >
          <button class="ep-ssun-btn ep-press" style={{ height: `${L.d / 2}px` }} tabIndex={s.visible ? 0 : -1} aria-label={g.name} onClick={() => go(idx + j)}>
            <Banner game={g} src={g.header} />
            <Badges game={g} />
          </button>
          <span class="ep-ssun-name" style={{ height: `${LABEL_H}px` }}>
            {g.name}
          </span>
        </div>,
      );
    }
  }
  const isRun = running?.id === sel.id;
  return (
    <div class={`ep-sun-stage${L?.standing ? " standing" : ""}`} ref={ref} style={{ "--ep-hue": hue }} {...swipe}>
      {L && (
        <>
          <div class="ep-sky" style={{ height: `${L.sun.y}px` }} />
          <div class="ep-ground" style={{ top: `${L.sun.y}px` }} />
          {/* A new key per game: the old sun goes down at once, the new one rises (one shot). */}
          <button
            key={sel.id}
            class={`ep-bigsun ep-press${isRun ? " running" : ""}`}
            style={{ left: `${L.sun.x - L.sun.r}px`, top: `${L.sun.y - L.sun.r}px`, width: `${2 * L.sun.r}px`, height: `${L.sun.r}px` }}
            onClick={() => open(sel.id)}
            aria-label={sel.name}
          >
            <span class="ep-bigsun-disc">
              <Banner game={sel} src={[sel.hero, sel.header]} />
            </span>
          </button>
          {suns}
          <Arrow dir="prev" at={L.prev} standing={false} disabled={idx <= 0} onClick={() => go(idx - 1)} />
          <Arrow dir="next" at={L.next} standing={false} disabled={idx >= games.length - 1} onClick={() => go(idx + 1)} />
          <Dock
            game={sel}
            running={isRun}
            since={running?.since ?? 0}
            busy={busy}
            onPlay={() => play(sel as GameView)}
            class="ep-sun-dock"
            style={{ top: "0", left: "0", right: "0", height: `${DOCK_H}px` }}
          />
        </>
      )}
    </div>
  );
}
