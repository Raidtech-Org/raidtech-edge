// Edge side of AppSwap: the window on the Xeneon (if any), the open ones to send there, the drag and drop option.
import { useEffect, useState } from "preact/hooks";
import { useHubStatus } from "../../apps/widget/src/hooks.ts";
import { HUB_HTTP, hub } from "../../apps/widget/src/hub.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { setWindowState, useWindowState } from "./store.ts";
import { APPSWAP_ID, type WindowItem, type WindowState } from "./types.ts";
import "./appswap.css";

/** The list follows the PC while the view is on screen. */
const REFRESH_MS = 3000;

function AppIcon({ item }: { item: WindowItem }) {
  const [failed, setFailed] = useState(false);
  return (
    <span class="as-icon" aria-hidden="true">
      {item.icon && !failed ? <img src={HUB_HTTP + item.icon} alt="" onError={() => setFailed(true)} /> : <b>{(item.app || item.title).charAt(0).toUpperCase()}</b>}
    </span>
  );
}

/** The window's own title, without the app's name that most programs repeat at its end. */
const shortTitle = (w: WindowItem) => {
  const t = w.title;
  const cut = t.length - w.app.length;
  if (cut > 3 && t.slice(cut).toLowerCase() === w.app.toLowerCase()) return t.slice(0, cut).replace(/[\s\-–—|·]+$/, "") || t;
  return t;
};

/** Where to swipe from to come back: the dock's side, left when the Xeneon is wide, at the bottom upright (the CSS picks). */
const SwipeHint = () => (
  <>
    <span class="as-wide">{tr("Swipe from the left edge to come back here", "Glisse depuis le bord gauche pour revenir ici")}</span>
    <span class="as-tall">{tr("Swipe up from the bottom edge to come back here", "Glisse depuis le bord du bas vers le haut pour revenir ici")}</span>
  </>
);

export function AppSwapView() {
  useLang();
  const state = useWindowState();
  const online = useHubStatus() === "online";
  const [list, setList] = useState<WindowItem[]>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const placed = state?.window?.id;

  // A refusal is about the last tap: another window arriving or leaving makes it old.
  useEffect(() => setError(null), [placed]);

  useEffect(() => {
    if (!online || !state?.available || busy) return; // not while a window moves: the PC is at it; read again right after
    let stop = false;
    let timer = 0;
    const load = () => {
      const done = hub.request<WindowItem[]>(APPSWAP_ID, "list", undefined, 15_000).then((l) => { if (!stop) setList(l); }, () => {});
      void done.then(() => { if (!stop) timer = window.setTimeout(load, REFRESH_MS); });
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [online, state?.available, placed, !!busy]);

  const act = (key: string, action: string, payload?: unknown) => {
    setBusy(key);
    setError(null);
    hub
      .request<WindowState>(APPSWAP_ID, action, payload, 20_000)
      .then(setWindowState, (e: Error) => setError(e.message))
      .finally(() => setBusy(null));
  };

  if (!state) return <div class="as-view as-center"><p class="as-line as-muted">{tr("Looking at the open windows…", "Recherche des fenêtres ouvertes…")}</p></div>;
  if (!state.available)
    return (
      <div class="as-view as-center">
        <p class="as-line">
          {tr(
            "This Edge needs the hub's own window on the Xeneon: in the hub's tray menu, turn on Show on the XENEON EDGE. Inside iCUE it cannot make room for another app.",
            "Cet Edge a besoin de la fenêtre du hub sur le Xeneon : dans le menu de l'icône du hub, active Afficher sur le XENEON EDGE. Dans iCUE, il ne peut pas faire de place à une autre app.",
          )}
        </p>
      </div>
    );

  const w = state.window;
  return (
    <div class="as-view">
      <div class="as-side">
        <div>
          <h1 class="as-title">{tr("Send a window here", "Envoyer une fenêtre ici")}</h1>
          <p class="as-line as-muted"><SwipeHint /></p>
        </div>
        {w ? (
          <section class="as-now">
            <div class="as-now-head">
              <AppIcon key={w.id} item={w} />
              <div class="as-text">
                <strong>{w.app}</strong>
                <small>{w.filled ? tr("On the Xeneon, under this screen", "Sur le Xeneon, sous cet écran") : tr("This app keeps its own size", "Cette app garde sa propre taille")}</small>
              </div>
            </div>
            <div class="as-actions">
              <button class="as-btn as-primary" disabled={!!busy} onClick={() => act("show", "show")}>{tr("Show it", "L'afficher")}</button>
              <button class="as-btn" disabled={!!busy} onClick={() => act("back", "back")}>{tr("Put it back", "La remettre")}</button>
            </div>
          </section>
        ) : null}
        {error ? <p class="as-line as-error" role="alert">{error}</p> : null}
        <div class="as-row">
          <div class="as-text">
            <strong>{tr("Drag and drop", "Glisser-déposer")}</strong>
            <small>{tr("A window dragged here with the mouse fills the Xeneon", "Une fenêtre glissée ici à la souris remplit le Xeneon")}</small>
          </div>
          <button
            class={`cp-switch${state.drop ? " on" : ""}`}
            role="switch"
            aria-checked={state.drop}
            aria-label={tr("Drag and drop", "Glisser-déposer")}
            disabled={!!busy}
            onClick={() => act("drop", "set-drop", { on: !state.drop })}
          >
            <span />
          </button>
        </div>
      </div>
      <div class="as-list">
        {!list ? (
          <p class="as-line as-muted">{tr("Looking at the open windows…", "Recherche des fenêtres ouvertes…")}</p>
        ) : !list.length ? (
          <p class="as-line as-muted">{tr("No other window is open on the PC", "Aucune autre fenêtre n'est ouverte sur le PC")}</p>
        ) : (
          list.map((o) => (
            <button key={o.id} class={`as-tile${busy === o.id ? " busy" : ""}${o.elevated ? " locked" : ""}`} disabled={!!busy} onClick={() => act(o.id, "send", { id: o.id })}>
              <AppIcon item={o} />
              <span class="as-text">
                <strong>{o.app}</strong>
                <small>{o.elevated ? tr("Runs as administrator: cannot be moved", "Lancée en administrateur : impossible à déplacer") : shortTitle(o)}</small>
              </span>
              {o.minimized && !o.elevated ? <span class="as-tag">{tr("Minimized", "Réduite")}</span> : null}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
