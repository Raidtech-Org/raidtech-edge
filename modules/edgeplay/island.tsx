import { useEffect, useState } from "preact/hooks";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr } from "../../apps/widget/src/i18n.ts";
import type { IslandSpec } from "../../apps/widget/src/modules/types.ts";
import { runningGame, useCalm, useEdgePlay } from "./store.ts";
import { Cover, SessionClock, tint } from "./views/parts.tsx";

const HOUR = 3_600_000;

/** Re-renders every half minute: the slim view's ring moves with the session. */
function useTick(on: boolean) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [on]);
}

/**
 * The same island as a description (Raidtech Edge Hub 0.16+: the hub draws it). Marked as a game: with "quiet while
 * playing", the other Edges' pop-ups wait.
 * - Alone ("Poster"): the game's art behind the pill, the box cover, the name, a live dot, "Playing" and the clock.
 * - Sharing the row with other islands ("Compact", `slim`): the round cover with a ring that goes round each hour of
 *   play, and hours:minutes. Hubs before 0.16.5 ignore the art, the ring and the slim view: cover, name and clock.
 */
export function useEdgePlayIsland(): IslandSpec | null {
  const s = useEdgePlay();
  const game = runningGame(s);
  useTick(!!game?.cover && !!s?.running);
  if (!s?.running || !game) return null;
  const letter = [...game.name.trim()][0]?.toUpperCase() ?? "?";
  const icon = { icon: () => <b class="ep-isl-letter" style={{ "--ep-hue": tint(game.name) }}>{letter}</b> };
  const cover = game.cover ? HUB_HTTP + game.cover : undefined;
  const since = s.running.since;
  return {
    key: `game-${game.id}`,
    priority: "live",
    game: true,
    leading: cover ? { image: cover, round: false, poster: true } : icon,
    backdrop: game.hero ? HUB_HTTP + game.hero : undefined,
    title: game.name,
    subtitle: tr("Playing", "En jeu"),
    live: true,
    timer: since,
    slim: {
      leading: cover ? { image: cover, ring: ((Date.now() - since) % HOUR) / HOUR } : icon,
      backdrop: undefined,
      title: undefined,
      subtitle: undefined,
      live: false,
      timerShort: true,
    },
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
      <button class="ep-isl-main" onClick={onOpen} aria-label={tr(`${game.name}: open EdgeStart`, `${game.name} : ouvrir EdgeStart`)}>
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
