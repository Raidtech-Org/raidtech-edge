// Étagère: a row of portrait covers across the Xeneon, a grid of covers when it stands up (EdgePlay v1's view).
import { useLayoutEffect, useRef } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import type { GameView } from "../types.ts";
import { Badges, Cover, inClass, SessionClock } from "./parts.tsx";
import type { ViewProps } from "./types.ts";

function Tile({ game, index, running, since, onOpen }: { game: GameView; index: number; running: boolean; since: number; onOpen(): void }) {
  return (
    <button class={`ep-tile${inClass(index)} ep-press${running ? " running" : ""}`} style={{ "--i": index }} onClick={onOpen} aria-label={game.name}>
      <span class="ep-cover">
        <Cover game={game} />
        <Badges game={game} />
        {running && (
          <span class="ep-playing">
            <i class="ep-dot" />
            {tr("Playing", "En jeu")} · <SessionClock since={since} />
          </span>
        )}
      </span>
    </button>
  );
}

export function Shelf({ games, running, memory, open }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Back from a sheet: the shelf where it was (one axis scrolls, the other clamps to 0).
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && memory.scroll) {
      el.scrollLeft = memory.scroll;
      el.scrollTop = memory.scroll;
    }
  }, []);
  return (
    <div
      class="ep-shelf"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        // A late event from a shelf already gone (a sheet opened) would read 0.
        if (el.isConnected) memory.scroll = Math.max(el.scrollLeft, el.scrollTop);
      }}
    >
      {games.map((g, i) => (
        <Tile key={g.id} game={g} index={i} running={running?.id === g.id} since={running?.since ?? 0} onOpen={() => open(g.id)} />
      ))}
    </div>
  );
}
