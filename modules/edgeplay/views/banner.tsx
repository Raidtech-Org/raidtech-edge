// A landscape banner for a game (Full grid, Featured's hero): its art when it has some, else its cover centred on
// a band tinted for the game (and, with no cover either, the letter tile).
import { useState } from "preact/hooks";
import { HUB_HTTP } from "../../../apps/widget/src/hub.ts";
import type { GameView } from "../types.ts";
import { Cover, tint } from "./parts.tsx";

/**
 * `src` is one URL or a list tried in order (a broken one falls to the next, then to the band). Keyed by the list: new
 * art starts with a fresh "did not load" count (no stale first render).
 */
export function Banner({ game, src }: { game: GameView; src?: string | (string | undefined)[] }) {
  const list = (Array.isArray(src) ? src : [src]).filter((s): s is string => !!s);
  return <BannerArt key={list.join("|")} game={game} list={list} />;
}

function BannerArt({ game, list }: { game: GameView; list: string[] }) {
  const [failed, setFailed] = useState(0);
  const src = list[failed];
  if (src) return <img class="ep-banner-img" src={HUB_HTTP + src} alt="" loading="lazy" draggable={false} onError={() => setFailed((n) => n + 1)} />;
  return (
    <span class="ep-band" style={{ "--ep-hue": tint(game.name) }}>
      <span class="ep-band-cover">
        <Cover game={game} small />
      </span>
    </span>
  );
}
