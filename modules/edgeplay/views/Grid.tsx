// Full grid: a wide banner per game, the whole library at once when it fits (two rows lying, as many rows as fit
// standing), scrolling when it cannot.
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { GameView } from "../types.ts";
import { Banner } from "./banner.tsx";
import { gridLayout } from "./gridlayout.ts";
import { Badges, inClass, SessionClock } from "./parts.tsx";
import type { ViewProps } from "./types.ts";

function Tile({ game, index, running, since, onOpen }: { game: GameView; index: number; running: boolean; since: number; onOpen(): void }) {
  return (
    <button class={`ep-gtile${inClass(index)} ep-press${running ? " running" : ""}`} style={{ "--i": index }} onClick={onOpen} aria-label={game.name}>
      <span class="ep-cover">
        <Banner game={game} src={game.header} />
        <Badges game={game} />
        <span class="ep-gname">
          {running && <i class="ep-dot" />}
          <span>{game.name}</span>
          {running && (
            <small>
              <SessionClock since={since} />
            </small>
          )}
        </span>
      </span>
    </button>
  );
}

export function Grid({ games, running, memory, open }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, gap: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      setSize((p) => (p.w === el.clientWidth && p.h === el.clientHeight && p.gap === gap ? p : { w: el.clientWidth, h: el.clientHeight, gap }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const measured = size.w > 0 && size.h > 0;
  const layout = measured ? gridLayout(games.length, size.w, size.h, size.gap) : null;

  // Back from a sheet: the grid where it was (one axis scrolls, the other clamps to 0).
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && measured && memory.scroll) {
      el.scrollLeft = memory.scroll;
      el.scrollTop = memory.scroll;
    }
  }, [measured]);

  let style: Record<string, string> = {};
  let mode = "";
  if (layout?.kind === "fit") {
    style = { gridTemplateColumns: `repeat(${layout.cols}, ${layout.cellW}px)`, gridTemplateRows: `repeat(${layout.rows}, ${layout.cellH}px)`, justifyContent: "center", alignContent: size.h > size.w ? "start" : "center" };
  } else if (layout?.axis === "x") {
    mode = " scroll-x";
    style = { gridAutoFlow: "column", gridTemplateRows: `repeat(${layout.rows}, ${layout.cellH}px)`, gridAutoColumns: `${layout.cellW}px` };
  } else if (layout) {
    mode = " scroll-y";
    style = { gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`, gridAutoRows: `${layout.cellH}px` };
  }

  return (
    <div
      class={`ep-grid${mode}`}
      ref={ref}
      style={style}
      aria-label={tr("Full grid", "Grille complète")}
      onScroll={(e) => {
        const el = e.currentTarget;
        // A late event from a grid already gone (a sheet opened) would read 0.
        if (el.isConnected) memory.scroll = Math.max(el.scrollLeft, el.scrollTop);
      }}
    >
      {measured &&
        games.map((g, i) => <Tile key={g.id} game={g} index={i} running={running?.id === g.id} since={running?.since ?? 0} onOpen={() => open(g.id)} />)}
    </div>
  );
}
