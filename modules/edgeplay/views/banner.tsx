// A landscape banner for a game (Full grid, Featured's hero): its art when it has some, else its cover centred on
// a band tinted for the game (and, with no cover either, the letter tile).
import { useEffect, useState } from "preact/hooks";
import { HUB_HTTP } from "../../../apps/widget/src/hub.ts";
import type { GameView } from "../types.ts";
import { Cover, tint } from "./parts.tsx";

export function Banner({ game, src }: { game: GameView; src?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  if (src && !broken) return <img class="ep-banner-img" src={HUB_HTTP + src} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />;
  return (
    <span class="ep-band" style={{ "--ep-hue": tint(game.name) }}>
      <span class="ep-band-cover">
        <Cover game={game} small />
      </span>
    </span>
  );
}
