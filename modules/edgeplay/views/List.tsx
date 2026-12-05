// Liste: one line per game with its facts and Play at the end. Two columns of lines on a wide lying screen.
import { useLayoutEffect, useRef } from "preact/hooks";
import { getLang, tr } from "../../../apps/widget/src/i18n.ts";
import { PlayIcon, ScreenIcon } from "../../../apps/widget/src/icons.tsx";
import { formatAgo, formatDuration, formatSize } from "../format.ts";
import type { GameView } from "../types.ts";
import { Badges, Cover, inClass, SessionClock } from "./parts.tsx";
import type { ViewProps } from "./types.ts";

function Line({ game, index, running, since, busy, onOpen, onPlay }: { game: GameView; index: number; running: boolean; since: number; busy: boolean; onOpen(): void; onPlay(): void }) {
  const lang = getLang();
  const played = game.playtimeMin === undefined ? "—" : formatDuration(game.playtimeMin);
  const last = game.lastPlayed ? formatAgo(game.lastPlayed, Date.now(), lang) : tr("Never", "Jamais");
  const size = game.sizeOnDisk > 0 ? formatSize(game.sizeOnDisk, lang) : "—";
  const live = tr("Playing", "En jeu");
  return (
    <div class={`ep-line${inClass(index)}${running ? " running" : ""}`} style={{ "--i": index }}>
      <button class="ep-line-main" onClick={onOpen} aria-label={game.name}>
        <span class="ep-line-cover">
          <span class="ep-cover">
            <Cover game={game} small />
            <Badges game={game} />
          </span>
        </span>
        <span class="ep-line-name">
          <strong>{game.name}</strong>
          <small class="ep-line-sub">
            {running ? (
              <>
                <i class="ep-dot" /> {live} · <SessionClock since={since} />
              </>
            ) : (
              `${played} · ${last}`
            )}
          </small>
        </span>
        <span class="ep-line-fact">{played}</span>
        <span class="ep-line-fact when">{running ? (
            <span class="ep-line-live">
              <i class="ep-dot" /> <SessionClock since={since} />
            </span>
          ) : (
            last
          )}
        </span>
        <span class="ep-line-fact size">{size}</span>
      </button>
      <button class={`ep-line-play${running ? " front" : ""}`} onClick={onPlay} disabled={busy} aria-label={running ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer")}>
        {running ? <ScreenIcon /> : <PlayIcon />}
        <span>{running ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer")}</span>
      </button>
    </div>
  );
}

export function List({ games, running, memory, open, play, busy }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Back from a sheet: the list where it was.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && memory.scroll) el.scrollTop = memory.scroll;
  }, []);
  return (
    <div
      class="ep-list"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        // A late event from a list already gone (a sheet opened) would read 0.
        if (el.isConnected) memory.scroll = el.scrollTop;
      }}
    >
      {games.map((g, i) => (
        <Line key={g.id} game={g} index={i} running={running?.id === g.id} since={running?.since ?? 0} busy={busy} onOpen={() => open(g.id)} onPlay={() => play(g)} />
      ))}
    </div>
  );
}
