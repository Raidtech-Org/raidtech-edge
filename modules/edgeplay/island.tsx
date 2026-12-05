import { tr } from "../../apps/widget/src/i18n.ts";
import { Cover, SessionClock } from "./EdgePlayView.tsx";
import { runningGame, useCalm, useEdgePlay } from "./store.ts";

/** While a game runs and another Edge is on screen: its cover, its name and the session clock; a tap opens EdgePlay. */
export function EdgePlayIsland({ onOpen }: { onOpen(): void }) {
  const s = useEdgePlay();
  const calm = useCalm();
  const game = runningGame(s);
  if (!s?.running || !game) return null;
  return (
    <div class={`ep-isl${calm}`} role="status">
      <button class="ep-isl-main" onClick={onOpen} aria-label={tr(`${game.name}: open EdgePlay`, `${game.name} : ouvrir EdgePlay`)}>
        <span class="ep-isl-cover">
          <Cover game={game} small />
        </span>
        <span class="ep-isl-text">
          <strong>{game.name}</strong>
          <small>
            <i class="ep-dot" />
            {tr("Playing", "En jeu")} · <SessionClock since={s.running.since} />
          </small>
        </span>
      </button>
    </div>
  );
}
