// Cartouches: a rack of cartridges (the cover is the label) and a console with a slot. A tap slides a cartridge into the
// slot, it never launches anything; the console then shows its name, playtime, Play and Sheet.
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { tr } from "../../../apps/widget/src/i18n.ts";
import { FileIcon, PlayIcon, ScreenIcon } from "../../../apps/widget/src/icons.tsx";
import { formatDuration } from "../format.ts";
import type { GameView } from "../types.ts";
import { Badges, Cover, inClass, SessionClock } from "./parts.tsx";
import type { ViewProps } from "./types.ts";

/** The cartridge: grip ridges, the cover as its label, the name under it, contacts at the bottom. */
function Cartridge({ game, running, since }: { game: GameView; running: boolean; since: number }) {
  return (
    <span class="ep-cartridge">
      <span class="ep-cart-body">
      <span class="ep-cart-grip" />
      <span class="ep-cart-label">
        <span class="ep-cover">
          <Cover game={game} small />
          <Badges game={game} />
          {running && (
            <span class="ep-playing">
              <i class="ep-dot" />
              {tr("Playing", "En jeu")} · <SessionClock since={since} />
            </span>
          )}
        </span>
      </span>
      <span class="ep-cart-name">{game.name}</span>
      <span class="ep-cart-pins" />
      </span>
    </span>
  );
}

export function Cartridges({ games, running, memory, open, play, busy }: ViewProps) {
  const rack = useRef<HTMLDivElement>(null);
  // The id of the cartridge that was just inserted by a tap: only that one slides (not when coming back from a sheet).
  const [slid, setSlid] = useState<string | null>(null);
  // Back from a sheet: the rack where it was (one axis scrolls, the other clamps to 0).
  useLayoutEffect(() => {
    const el = rack.current;
    if (el && memory.scroll) {
      el.scrollLeft = memory.scroll;
      el.scrollTop = memory.scroll;
    }
  }, []);

  // The slot holds a game id; if that game is gone the slot is empty.
  const inSlot = games.find((g) => g.id === memory.slot);
  const isRun = !!inSlot && running?.id === inSlot.id;
  const insert = (g: GameView) => {
    if (g.id === memory.slot) return;
    memory.slot = g.id;
    setSlid(g.id);
  };
  const played = inSlot?.playtimeMin === undefined ? "—" : formatDuration(inSlot.playtimeMin);
  const playLabel = isRun ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer");

  return (
    <div class="ep-cart">
      <div
        class="ep-rack"
        ref={rack}
        onScroll={(e) => {
          const el = e.currentTarget;
          // A late event from a rack already gone (a sheet opened) would read 0.
          if (el.isConnected) memory.scroll = Math.max(el.scrollLeft, el.scrollTop);
        }}
      >
        {games.map((g, i) => (
          <button
            key={g.id}
            class={`ep-rack-item${inClass(i)} ep-press${running?.id === g.id ? " running" : ""}${g.id === inSlot?.id ? " seated" : ""}`}
            style={{ "--i": i }}
            aria-label={g.name}
            aria-pressed={g.id === inSlot?.id}
            onClick={() => insert(g)}
          >
            <Cartridge game={g} running={running?.id === g.id} since={running?.since ?? 0} />
          </button>
        ))}
      </div>
      <div class="ep-console">
        <div class="ep-slot-well">
          <span class="ep-slot-mouth" />
          {inSlot ? (
            <span key={inSlot.id} class={`ep-slot-cart${slid === inSlot.id ? " slide" : ""}${isRun ? " running" : ""}`}>
              <Cartridge game={inSlot} running={isRun} since={running?.since ?? 0} />
            </span>
          ) : (
            <span class="ep-slot-hint">{tr("Pick a cartridge", "Choisis une cartouche")}</span>
          )}
        </div>
        <div class="ep-cinfo">
          {inSlot ? (
            <>
              <strong class="ep-cinfo-name">{inSlot.name}</strong>
              <span class="ep-cinfo-facts">
                {isRun ? (
                  <>
                    <i class="ep-dot" /> {tr("Playing", "En jeu")} · <SessionClock since={running?.since ?? 0} />
                  </>
                ) : (
                  `${tr("Playtime", "Temps de jeu")} · ${played}`
                )}
              </span>
              <span class="ep-cinfo-btns">
                <button class={`ep-play ep-cinfo-play${isRun ? " front" : ""}`} onClick={() => play(inSlot)} disabled={busy} aria-label={playLabel}>
                  {isRun ? <ScreenIcon /> : <PlayIcon />}
                  <span>{playLabel}</span>
                </button>
                <button class="ep-cinfo-sheet ep-press" onClick={() => open(inSlot.id)} aria-label={tr("Sheet", "Fiche")}>
                  <FileIcon />
                  <span>{tr("Sheet", "Fiche")}</span>
                </button>
              </span>
            </>
          ) : (
            <span class="ep-cinfo-empty">{tr("Slide a cartridge into the console", "Glisse une cartouche dans la console")}</span>
          )}
        </div>
      </div>
    </div>
  );
}
