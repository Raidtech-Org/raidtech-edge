import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr } from "../../apps/widget/src/i18n.ts";
import type { IslandSpec } from "../../apps/widget/src/modules/types.ts";
import { runningGame, useCalm, useEdgePlay } from "./store.ts";
import { Cover, SessionClock, tint } from "./views/parts.tsx";

/**
 * The same island as a description (Raidtech Edge Hub 0.16+: the hub draws it): the cover, the game's name, "Playing"
 * and the session clock. Marked as a game: with "quiet while playing", the other Edges' pop-ups wait.
 */
export function useEdgePlayIsland(): IslandSpec | null {
  const s = useEdgePlay();
  const game = runningGame(s);
  if (!s?.running || !game) return null;
  const letter = [...game.name.trim()][0]?.toUpperCase() ?? "?";
  return {
    key: `game-${game.id}`,
    priority: "live",
    game: true,
    leading: game.cover
      ? { image: HUB_HTTP + game.cover, round: false }
      : { icon: () => <b class="ep-isl-letter" style={{ "--ep-hue": tint(game.name) }}>{letter}</b> },
    title: game.name,
    subtitle: tr("Playing", "En jeu"),
    timer: s.running.since,
  };
}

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
