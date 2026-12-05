// À la une: the lead game (the running one, else the last played) big with Play right there, the others as smaller
// covers beside it (lying) or below it (standing).
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { HUB_HTTP } from "../../../apps/widget/src/hub.ts";
import { getLang, tr } from "../../../apps/widget/src/i18n.ts";
import { PlayIcon, ScreenIcon } from "../../../apps/widget/src/icons.tsx";
import { formatAgo, formatDuration } from "../format.ts";
import type { GameView } from "../types.ts";
import { Banner } from "./banner.tsx";
import { Badges, Cover, inClass, SessionClock } from "./parts.tsx";
import type { ViewProps } from "./types.ts";

function SmallTile({ game, index, running, since, onOpen }: { game: GameView; index: number; running: boolean; since: number; onOpen(): void }) {
  return (
    <button class={`ep-ftile${inClass(index)} ep-press${running ? " running" : ""}`} style={{ "--i": index }} onClick={onOpen} aria-label={game.name}>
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

function Hero({ game, running, since, busy, onOpen, onPlay }: { game: GameView; running: boolean; since: number; busy: boolean; onOpen(): void; onPlay(): void }) {
  const [logoBroken, setLogoBroken] = useState(false);
  const lang = getLang();
  const played = game.playtimeMin === undefined ? "—" : formatDuration(game.playtimeMin);
  const last = game.lastPlayed ? formatAgo(game.lastPlayed, Date.now(), lang) : tr("Never", "Jamais");
  return (
    <div class={`ep-feat-hero ep-in${running ? " running" : ""}`} style={{ "--i": 0 }}>
      <button class="ep-feat-art" onClick={onOpen} aria-label={game.name}>
        <span class="ep-cover">
          <Banner game={game} src={[game.hero, game.header]} />
          <Badges game={game} />
        </span>
      </button>
      <div class="ep-feat-info">
        {game.logo && !logoBroken ? (
          <img class="ep-feat-logo" src={HUB_HTTP + game.logo} alt={game.name} draggable={false} onError={() => setLogoBroken(true)} />
        ) : (
          <h2 class="ep-feat-name">{game.name}</h2>
        )}
        <div class="ep-feat-facts">
          <span>
            <small>{tr("Playtime", "Temps de jeu")}</small>
            <strong>{played}</strong>
          </span>
          <span>
            <small>{tr("Last played", "Dernière partie")}</small>
            <strong>{last}</strong>
          </span>
        </div>
        <div class="ep-feat-act">
          {running && (
            <span class="ep-live">
              <i class="ep-dot" />
              {tr("Playing", "En jeu")} · <SessionClock since={since} />
            </span>
          )}
          <button class={`ep-play ep-feat-play${running ? " front" : ""}`} onClick={onPlay} disabled={busy}>
            {running ? <ScreenIcon /> : <PlayIcon />}
            {running ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Featured({ games, running, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Back from a sheet: the strip of covers where it was (one axis scrolls, the other clamps to 0).
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && memory.scroll) {
      el.scrollLeft = memory.scroll;
      el.scrollTop = memory.scroll;
    }
  }, []);
  const lead = games[0];
  if (!lead) return <div class="ep-feat" />;
  const rest = games.slice(1);
  return (
    <div class={`ep-feat${rest.length ? "" : " alone"}`} style={{ "--cols": Math.max(1, Math.ceil(rest.length / 2)) }}>
      <Hero key={lead.id} game={lead} running={running?.id === lead.id} since={running?.since ?? 0} busy={busy} onOpen={() => open(lead.id)} onPlay={() => play(lead)} />
      {rest.length > 0 && (
        <div
          class="ep-feat-rest"
          ref={ref}
          onScroll={(e) => {
            const el = e.currentTarget;
            // A late event from a strip already gone (a sheet opened) would read 0.
            if (el.isConnected) memory.scroll = Math.max(el.scrollLeft, el.scrollTop);
          }}
        >
          {rest.map((g, i) => (
            <SmallTile key={g.id} game={g} index={i + 1} running={running?.id === g.id} since={running?.since ?? 0} onOpen={() => open(g.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
