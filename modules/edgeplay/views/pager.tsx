// What Carousel and the sunrise view share: the measured stage, swipe reading, the side arrows and the dock (name, facts, Play).
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { PlayIcon, ScreenIcon } from "../../../apps/widget/src/icons.tsx";
import { formatDuration } from "../format.ts";
import type { GameView } from "../types.ts";
import { SessionClock } from "./parts.tsx";
import { ARROW, swipeStep, swipeSteps, TAP_SLOP } from "./stepmath.ts";

/** The size of an element and its gap in px, kept up to date. 0 x 0 until measured. */
export function useBox(ref: RefObject<HTMLElement>) {
  const [box, setBox] = useState({ w: 0, h: 0, gap: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const gap = parseFloat(getComputedStyle(el).rowGap) || 10;
      setBox((p) => (p.w === el.clientWidth && p.h === el.clientHeight && p.gap === gap ? p : { w: el.clientWidth, h: el.clientHeight, gap }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return box;
}

/**
 * Pointer handlers for the stage: a swipe along the span moves by as many games as it travelled (`spacing` px each,
 * more for a quick flick; one when `spacing` is 0), and the click it ends with is swallowed.
 */
export function useSwipe(standing: boolean, onStep: (by: number) => void, spacing = 0) {
  const from = useRef<{ x: number; y: number; t: number } | null>(null);
  const dragged = useRef(false);
  return {
    onPointerDown: (e: PointerEvent) => {
      from.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      dragged.current = false;
    },
    onPointerUp: (e: PointerEvent) => {
      const f = from.current;
      from.current = null;
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      if (Math.hypot(dx, dy) > TAP_SLOP) dragged.current = true;
      const by = spacing > 0 ? swipeSteps(dx, dy, e.timeStamp - f.t, standing, spacing) : swipeStep(dx, dy, standing);
      if (by) onStep(by);
    },
    onPointerCancel: () => {
      from.current = null;
    },
    // A swipe must not open a game or pick a satellite.
    onClickCapture: (e: MouseEvent) => {
      if (dragged.current) {
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };
}

export function Arrow({ dir, at, standing, disabled, onClick }: { dir: "prev" | "next"; at: { x: number; y: number }; standing: boolean; disabled: boolean; onClick(): void }) {
  return (
    <button
      class={`ep-arrow ep-press${standing ? " standing" : ""}`}
      style={{ left: `${at.x - ARROW / 2}px`, top: `${at.y - ARROW / 2}px` }}
      disabled={disabled}
      onClick={onClick}
      aria-label={dir === "prev" ? tr("Previous game", "Jeu précédent") : tr("Next game", "Jeu suivant")}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
        <path d={dir === "prev" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  );
}

/** The selected game's name and playtime with Play under them. */
export function Dock({ game, running, since, busy, onPlay, class: cls, style }: { game: GameView; running: boolean; since: number; busy: boolean; onPlay(): void; class?: string; style?: Record<string, string> }) {
  const played = game.playtimeMin === undefined ? "—" : formatDuration(game.playtimeMin);
  return (
    <div class={`ep-dock${cls ? ` ${cls}` : ""}`} style={style}>
      <strong class="ep-dock-name">{game.name}</strong>
      <span class="ep-dock-facts">
        {running ? (
          <>
            <i class="ep-dot" /> {tr("Playing", "En jeu")} · <SessionClock since={since} />
          </>
        ) : (
          `${tr("Playtime", "Temps de jeu")} · ${played}`
        )}
      </span>
      <button class={`ep-play ep-dock-play${running ? " front" : ""}`} onClick={onPlay} disabled={busy} aria-label={running ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer")}>
        {running ? <ScreenIcon /> : <PlayIcon />}
        <span>{running ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer")}</span>
      </button>
    </div>
  );
}
