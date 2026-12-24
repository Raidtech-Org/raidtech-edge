// Edge side of CockpitSwap: where Spooner Systems is, and the one button that hands the Xeneon over to it.
import { useEffect, useState } from "preact/hooks";
import { useHubStatus } from "../../apps/widget/src/hooks.ts";
import { hub } from "../../apps/widget/src/hub.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import "./cockpitswap.css";
import { CockpitSwapLogo } from "./CockpitSwapIcon.tsx";
import { COCKPITSWAP_ID, type CockpitState } from "./types.ts";

let last: CockpitState | undefined;

function useCockpit(): [CockpitState | undefined, (s: CockpitState) => void] {
  const status = useHubStatus();
  const [state, setState] = useState(last);
  const set = (s: CockpitState) => {
    last = s;
    setState(s);
  };
  useEffect(() => hub.on<CockpitState>(COCKPITSWAP_ID, "state", set), []);
  useEffect(() => {
    if (status === "online") hub.request<CockpitState>(COCKPITSWAP_ID, "state", undefined, 15_000).then(set, () => {});
  }, [status]);
  return [state, set];
}

/** Where to swipe from to come back: the dock's side, left when the Xeneon is wide, at the bottom upright. */
const swipeHint = () =>
  window.innerHeight > window.innerWidth
    ? tr("To come back, swipe up from the bottom edge.", "Pour revenir, glisse depuis le bord du bas vers le haut.")
    : tr("To come back, swipe from the left edge toward the middle.", "Pour revenir, glisse depuis le bord gauche vers le milieu.");

export function CockpitSwapView() {
  useLang();
  const [state, set] = useCockpit();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = (action: string, timeout = 15_000) => {
    setBusy(action);
    setError(null);
    hub
      .request<CockpitState>(COCKPITSWAP_ID, action, undefined, timeout)
      .then(set, (e: Error) => setError(e.message))
      .finally(() => setBusy(null));
  };

  let body;
  if (!state) {
    body = <p class="cs-line">{tr("Looking for Spooner Systems…", "Recherche de Spooner Systems…")}</p>;
  } else if (!state.screen) {
    body = (
      <p class="cs-line">
        {tr(
          "CockpitSwap needs the hub's own window on the Xeneon: in the hub's tray menu, turn on Show on the XENEON EDGE. Inside iCUE it cannot make room for another app.",
          "CockpitSwap a besoin de la fenêtre du hub sur le Xeneon : dans le menu de l'icône du hub, active Afficher sur le XENEON EDGE. Dans iCUE, il ne peut pas faire de place à une autre app.",
        )}
      </p>
    );
  } else if (!state.found) {
    body = (
      <>
        <p class="cs-line">
          {tr(
            "Spooner Systems is not on this PC yet. It is free: get it from its official page, unzip it, start it once, then come back here.",
            "Spooner Systems n'est pas encore sur ce PC. Il est gratuit : récupère-le sur sa page officielle, dézippe-le, lance-le une fois, puis reviens ici.",
          )}
        </p>
        <div class="cs-actions">
          <button class="cs-btn cs-primary" disabled={!!busy} onClick={() => act("site")}>
            {tr("Open its page on the PC", "Ouvrir sa page sur le PC")}
          </button>
          <button class="cs-btn" disabled={!!busy} onClick={() => act("find", 30_000)}>
            {busy === "find" ? tr("Looking…", "Recherche…") : tr("Look again", "Chercher à nouveau")}
          </button>
          <button class="cs-btn" disabled={!!busy} onClick={() => act("browse", 10 * 60_000)}>
            {busy === "browse" ? tr("Pick it on the PC…", "Choisis-le sur le PC…") : tr("Show where it is", "Indiquer où il est")}
          </button>
        </div>
      </>
    );
  } else {
    // Older hubs cannot put a floating window on the Xeneon.
    const floating = state.mode === "window" && !state.canPlace;
    const label = state.starting || busy === "swap"
      ? tr("Starting Spooner Systems…", "Lancement de Spooner Systems…")
      : state.running
        ? tr("Switch to Spooner Systems", "Passer à Spooner Systems")
        : tr("Start Spooner Systems", "Lancer Spooner Systems");
    body = (
      <>
        <p class="cs-line cs-muted">
          <span class={`cs-dot${state.running ? " on" : ""}`} />
          {state.running ? tr("Running", "Lancé") : tr("Not running", "Pas lancé")}
          {state.folder ? ` · ${state.folder}` : ""}
        </p>
        {floating ? (
          <p class="cs-line cs-warn">
            {tr(
              "Spooner Systems is set to a floating window, so it would not open on the Xeneon. In its Settings > GENERAL > SCREEN, choose FILL THE SCREEN or AUTOMATIC.",
              "Spooner Systems est réglé en fenêtre flottante : il ne s'ouvrirait pas sur le Xeneon. Dans ses Settings > GENERAL > SCREEN, choisis FILL THE SCREEN ou AUTOMATIC.",
            )}
          </p>
        ) : null}
        <div class="cs-actions">
          <button class="cs-btn cs-primary cs-go" disabled={!!busy || state.starting || floating} onClick={() => act("swap", 45_000)}>
            {label}
          </button>
          {state.placed ? (
            <button class="cs-btn" disabled={!!busy} onClick={() => act("back")}>
              {tr("Put its window back", "Remettre sa fenêtre")}
            </button>
          ) : null}
          <button class="cs-btn" disabled={!!busy} onClick={() => act("browse", 10 * 60_000)}>
            {tr("Another copy", "Autre copie")}
          </button>
        </div>
        <p class="cs-line cs-muted">{swipeHint()}</p>
      </>
    );
  }

  return (
    <div class="cs-view">
      <div class="cs-card">
        <div class="cs-head">
          <span class="cs-mark">
            <CockpitSwapLogo />
          </span>
          <div>
            <h1 class="cs-title">CockpitSwap</h1>
            <p class="cs-sub">{tr("Hands the Xeneon to Spooner Systems", "Passe le Xeneon à Spooner Systems")}</p>
          </div>
        </div>
        {body}
        {error ? <p class="cs-line cs-error">{error}</p> : null}
      </div>
      <p class="cs-small">
        {tr(
          "Spooner Systems is a free, fan-made Star Citizen app by CitizenSpooner, not made by Raidtech Edge. CockpitSwap only starts the copy you installed and makes room for its window.",
          "Spooner Systems est une app Star Citizen gratuite faite par un fan, CitizenSpooner, pas par Raidtech Edge. CockpitSwap lance seulement la copie que tu as installée et fait de la place à sa fenêtre.",
        )}
      </p>
    </div>
  );
}
