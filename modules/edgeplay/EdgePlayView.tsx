// EdgePlay: the installed games in the view chosen on the Settings page (views/), under one top bar (title, sort
// tabs and Hidden, Surprise me, the gear), sorted like the PC library, favorites first; a tap opens the game's sheet.
import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { EyeOffIcon, GearIcon, ReloadIcon, ShuffleIcon } from "../../apps/widget/src/icons.tsx";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { GameSheet } from "./GameSheet.tsx";
import { usePlay } from "./play.ts";
import { Settings } from "./Settings.tsx";
import { useAct, useCalm, useEdgePlay, useKeys } from "./store.ts";
import type { EdgePlayState, GameView, SortBy, ViewId } from "./types.ts";
import { leadFirst, memoryFor } from "./viewlogic.ts";
import { shownView, VIEWS } from "./views/index.ts";
import "./edgeplay.css";
import "./views/views.css";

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

/**
 * Holds the view with its entrance, fixed for this mount: the library's stagger the first time it shows, a fade and
 * slide when the view changed since, nothing on Back from a sheet. Calm stops both at once (ep-calm in the CSS).
 */
function Stage({ enter, children }: { enter: string; children: ComponentChildren }) {
  const [cls] = useState(enter);
  return <div class={`ep-stage${cls}`}>{children}</div>;
}

export function EdgePlayView() {
  useLang();
  const s = useEdgePlay();
  const act = useAct();
  const { toast } = useNav();
  const calm = useCalm();
  const keys = useKeys();
  const { play, busy: playing } = usePlay();
  const [hiddenShelf, setHiddenShelf] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  // The last view shown (undefined until the library first shows): picks the Stage's entrance.
  const shown = useRef<ViewId | undefined>(undefined);

  const open = openId ? s?.games.find((g) => g.id === openId) : undefined;
  const view: ViewId = shownView(s?.view);
  const list = s ? shelfGames(s, hiddenShelf) : [];
  const showing = !!s && !openId && !settings && list.length > 0;
  useEffect(() => {
    if (showing) shown.current = view;
  });

  if (open && s) return <GameSheet game={open} running={s.running} calm={calm + keys} onBack={() => setOpenId(null)} />;
  if (settings) return <Settings calm={calm + keys} onBack={() => setSettings(false)} />;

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

  const empty = s && !s.games.length;
  const entry = VIEWS[view];
  const games = entry.lead ? leadFirst(list, s?.running?.id, hiddenShelf) : list;
  const key = `${view}|${s?.sort}|${hiddenShelf ? "hidden" : "all"}`;
  const enter = calm ? "" : shown.current === undefined ? " ep-arrive" : shown.current !== view ? " ep-swap" : "";

  return (
    <div class={`ep${calm}${keys}`}>
      <div class="ep-top">
        <h1 class="ep-title">EdgeStart</h1>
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
        <button class="ep-gear" onClick={() => setSettings(true)} aria-label={tr("Settings", "Réglages")}>
          <GearIcon />
        </button>
      </div>

      {!s ? (
        <div class="ep-empty">{tr("Loading…", "Chargement…")}</div>
      ) : empty ? (
        <div class="ep-empty">
          <strong>{tr("No games found", "Aucun jeu trouvé")}</strong>
          <span>{tr(
            "EdgeStart shows the games installed with Steam, Epic Games, Battle.net, Riot, Ubisoft Connect, GOG, Rockstar Games, the EA app, Xbox, HoYoPlay, Amazon Games and the RSI Launcher, plus Roblox and Minecraft (official launcher, Prism, PolyMC, ATLauncher).",
            "EdgeStart montre les jeux installés avec Steam, Epic Games, Battle.net, Riot, Ubisoft Connect, GOG, Rockstar Games, l'EA app, Xbox, HoYoPlay, Amazon Games et le RSI Launcher, plus Roblox et Minecraft (launcher officiel, Prism, PolyMC, ATLauncher).",
          )}</span>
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
        <Stage key={view} enter={enter}>
          <entry.View
            key={key}
            games={games}
            running={s.running}
            calm={calm}
            memory={memoryFor(key)}
            open={setOpenId}
            play={play}
            busy={playing}
          />
        </Stage>
      )}
    </div>
  );
}
