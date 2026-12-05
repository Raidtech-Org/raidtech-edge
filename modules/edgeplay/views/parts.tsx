// Pieces every view (and the island) draws the same way: a game's cover, its badges, the session clock.
import { useEffect, useState } from "preact/hooks";
import { useNow } from "../../../apps/widget/src/hooks.ts";
import { HUB_HTTP } from "../../../apps/widget/src/hub.ts";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { DownloadIcon, StarIcon } from "../../../apps/widget/src/icons.tsx";
import { formatClock } from "../format.ts";
import type { GameView } from "../types.ts";

/** The library's arrival stagger is for the first screenful: later items just appear (no hundreds of animations). */
export const inClass = (i: number) => (i < 16 ? " ep-in" : "");

/** A deep, stable tint per game for its letter tile. */
export function tint(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

/** The game's portrait cover, or a tile with its initial when it has none (or the file does not load). */
export function Cover({ game, small }: { game: GameView; small?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [game.cover]);
  if (game.cover && !broken)
    return <img class="ep-cover-img" src={HUB_HTTP + game.cover} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />;
  const hue = tint(game.name);
  const letter = [...game.name.trim()][0]?.toUpperCase() ?? "?";
  return (
    <span class="ep-letter" style={{ "--ep-hue": hue }}>
      <b>{letter}</b>
      {!small && <small>{game.name}</small>}
    </span>
  );
}

/** Favorite (top left) and update pending (top right), inside a positioned cover. */
export function Badges({ game }: { game: GameView }) {
  return (
    <>
      {game.favorite && (
        <span class="ep-badge fav" title={tr("Favorite", "Favori")}>
          <StarIcon filled />
        </span>
      )}
      {game.updatePending && (
        <span class="ep-badge update" title={tr("Update pending", "Mise à jour en attente")}>
          <DownloadIcon />
        </span>
      )}
    </>
  );
}

/** Time since the session started, ticking each second (only where a game runs). */
export function SessionClock({ since }: { since: number }) {
  const now = useNow(1000).getTime();
  return <>{formatClock(now - since)}</>;
}
