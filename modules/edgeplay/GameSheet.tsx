// A game's sheet: its hero art full-bleed, its logo, Play (or, while it runs, its clock and Bring to front), what
// the PC knows about it, and the favorite and hide switches.
import { useState } from "preact/hooks";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { getLang, tr } from "../../apps/widget/src/i18n.ts";
import { BackIcon, DownloadIcon, EyeOffIcon, PlayIcon, ScreenIcon, StarIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { formatAgo, formatClock, formatDuration, formatSize } from "./format.ts";
import { useAct } from "./store.ts";
import type { GameView, Running } from "./types.ts";

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div class="ep-fact">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

function Switch({ kind, on, label, icon, onPress }: { kind: string; on: boolean; label: string; icon: preact.ComponentChildren; onPress(): void }) {
  return (
    <button class={`ep-switch ${kind}${on ? " on" : ""}`} role="switch" aria-checked={on} onClick={onPress}>
      {icon}
      <span>{label}</span>
      <i class="ep-knob" />
    </button>
  );
}

export function GameSheet({ game, running, calm, onBack }: { game: GameView; running: Running | null; calm: string; onBack(): void }) {
  const act = useAct();
  const { toast } = useNav();
  const now = useNow(1000).getTime();
  const [busy, setBusy] = useState(false);
  const [heroBroken, setHeroBroken] = useState(false);
  const [logoBroken, setLogoBroken] = useState(false);
  const lang = getLang();
  const live = running?.id === game.id ? running : null;

  // The hero banner, else the cover stretched behind (blurred, except in Lite mode).
  const hero = !heroBroken && game.hero ? game.hero : game.cover;
  const fromCover = hero === game.cover;

  const play = () => {
    setBusy(true);
    if (!live) toast(tr(`Starting ${game.name}…`, `Lancement de ${game.name}…`));
    void act("launch", { id: game.id }).finally(() => setBusy(false));
  };

  return (
    <div class={`ep ep-sheet${calm}`}>
      <div class={`ep-hero${fromCover ? " from-cover" : ""}`}>
        {hero && <img src={HUB_HTTP + hero} alt="" draggable={false} onError={() => (fromCover ? undefined : setHeroBroken(true))} />}
      </div>

      <button class="ep-back" onClick={onBack} aria-label={tr("Back", "Retour")}>
        <BackIcon />
      </button>

      <div class="ep-sheet-body">
        <div class="ep-brand">
          {game.logo && !logoBroken ? (
            <img class="ep-logo" src={HUB_HTTP + game.logo} alt={game.name} draggable={false} onError={() => setLogoBroken(true)} />
          ) : (
            <h1 class="ep-name">{game.name}</h1>
          )}
          {game.updatePending && (
            <span class="ep-tag">
              <DownloadIcon />
              {tr("Update pending", "Mise à jour en attente")}
            </span>
          )}
        </div>

        <div class="ep-actions">
          {live && (
            <span class="ep-live">
              <i class="ep-dot" />
              {tr("Running", "En cours")} · {formatClock(now - live.since)}
            </span>
          )}
          <button class={`ep-play${live ? " front" : ""}`} onClick={play} disabled={busy}>
            {live ? <ScreenIcon /> : <PlayIcon />}
            {live ? tr("Bring to front", "Mettre devant") : tr("Play", "Jouer")}
          </button>
        </div>

        <div class="ep-facts">
          <Fact label={tr("Playtime", "Temps de jeu")} value={game.playtimeMin === undefined ? "—" : formatDuration(game.playtimeMin)} />
          <Fact label={tr("Last played", "Dernière partie")} value={game.lastPlayed ? formatAgo(game.lastPlayed, now, lang) : tr("Never", "Jamais")} />
          <Fact label={tr("Size", "Taille")} value={game.sizeOnDisk > 0 ? formatSize(game.sizeOnDisk, lang) : "—"} />
        </div>

        <div class="ep-switches">
          <Switch kind="fav" on={game.favorite} label={tr("Favorite", "Favori")} icon={<StarIcon filled={game.favorite} />} onPress={() => void act("favorite", { id: game.id, value: !game.favorite })} />
          <Switch kind="hide" on={game.hidden} label={tr("Hidden", "Masqué")} icon={<EyeOffIcon />} onPress={() => void act("hide", { id: game.id, value: !game.hidden })} />
        </div>
      </div>
    </div>
  );
}
