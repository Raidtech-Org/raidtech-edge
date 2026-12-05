// EdgePlay: the installed games as a shelf of portrait covers (a row across the Xeneon, a grid when it stands up),
// sorted like the PC library, favorites first; a tap opens the game's sheet, Play starts it.
import { useEffect, useState } from "preact/hooks";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { DownloadIcon, EyeOffIcon, ReloadIcon, ShuffleIcon, StarIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { formatClock } from "./format.ts";
import { GameSheet } from "./GameSheet.tsx";
import { useAct, useCalm, useEdgePlay } from "./store.ts";
import type { EdgePlayState, GameView, SortBy } from "./types.ts";
import "./edgeplay.css";

/** A deep, stable tint per game for its letter tile. */
function tint(name: string) {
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

type Shelf = SortBy | "hidden";

const SHELVES: { id: Shelf; label: () => string }[] = [
  { id: "recent", label: () => tr("Recent", "Récents") },
  { id: "playtime", label: () => tr("Playtime", "Temps de jeu") },
  { id: "name", label: () => tr("A-Z", "A-Z") },
  { id: "hidden", label: () => tr("Hidden", "Masqués") },
];

/** The hub's order (running game first, then the sort), favorites moved up within it; hidden games on their own shelf. */
function shelfGames(s: EdgePlayState, hidden: boolean): GameView[] {
  const list = s.games.filter((g) => g.hidden === hidden);
  const running = s.running?.id;
  const rank = (g: GameView) => (g.id === running ? 0 : g.favorite ? 1 : 2);
  return list.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).map((x) => x.g);
}

/** Time since the session started, ticking each second (only where a game runs). */
export function SessionClock({ since }: { since: number }) {
  const now = useNow(1000).getTime();
  return <>{formatClock(now - since)}</>;
}

function Tile({ game, running, since, onOpen }: { game: GameView; running: boolean; since: number; onOpen(): void }) {
  return (
    <button class={`ep-tile${running ? " running" : ""}`} onClick={onOpen} aria-label={game.name}>
      <span class="ep-cover">
        <Cover game={game} />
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

export function EdgePlayView() {
  useLang();
  const s = useEdgePlay();
  const act = useAct();
  const { toast } = useNav();
  const calm = useCalm();
  const [hiddenShelf, setHiddenShelf] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const root = `ep${calm}`;
  const open = openId ? s?.games.find((g) => g.id === openId) : undefined;
  if (open && s) return <GameSheet game={open} running={s.running} calm={calm} onBack={() => setOpenId(null)} />;

  const shelf: Shelf = hiddenShelf ? "hidden" : (s?.sort ?? "recent");
  const pick = (id: Shelf) => {
    if (id === "hidden") return setHiddenShelf(true);
    setHiddenShelf(false);
    if (s && id !== s.sort) void act("sort", { by: id });
  };
  const surprise = () => {
    setBusy(true);
    act<{ id: string | null }>("surprise")
      .then((r) => {
        if (r?.id) setOpenId(r.id);
        else if (r) toast(tr("No game to pick", "Aucun jeu à tirer"));
      })
      .finally(() => setBusy(false));
  };
  const refresh = () => {
    setBusy(true);
    act("refresh").finally(() => setBusy(false));
  };

  const games = s ? shelfGames(s, hiddenShelf) : [];
  const empty = s && !s.games.length;

  return (
    <div class={root}>
      <div class="ep-top">
        <h1 class="ep-title">EdgePlay</h1>
        <div class="ep-sorts" role="tablist">
          {SHELVES.map((x) => (
            <button key={x.id} role="tab" aria-selected={shelf === x.id} class={shelf === x.id ? "on" : ""} onClick={() => pick(x.id)} disabled={!s}>
              {x.id === "hidden" && <EyeOffIcon />}
              {x.label()}
            </button>
          ))}
        </div>
        <button class="ep-surprise" onClick={surprise} disabled={!s || busy || empty}>
          <ShuffleIcon />
          {tr("Surprise me", "Surprends-moi")}
        </button>
      </div>

      {!s ? (
        <div class="ep-empty">{tr("Loading…", "Chargement…")}</div>
      ) : empty ? (
        <div class="ep-empty">
          <strong>{tr("No games found", "Aucun jeu trouvé")}</strong>
          <span>{tr("EdgePlay shows the games installed with Steam and Epic Games.", "EdgePlay montre les jeux installés avec Steam et Epic Games.")}</span>
          <button class="ep-refresh" onClick={refresh} disabled={busy}>
            <ReloadIcon />
            {tr("Refresh", "Actualiser")}
          </button>
        </div>
      ) : !games.length ? (
        <div class="ep-empty">
          <span>{tr("No hidden games. Hide a game from its sheet.", "Aucun jeu masqué. Masque un jeu depuis sa fiche.")}</span>
        </div>
      ) : (
        <div class="ep-shelf">
          {games.map((g) => (
            <Tile key={g.id} game={g} running={s.running?.id === g.id} since={s.running?.since ?? 0} onOpen={() => setOpenId(g.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
