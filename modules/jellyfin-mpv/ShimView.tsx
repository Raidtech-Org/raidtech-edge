// The MPV Shim tab in EdgeFin: the program on the left, its remote in the middle (what the arrow keys do in its own
// library), and on the right what mpv alone can do (speed, delays, chapters) once the direct link is set up.
import type { ComponentChildren } from "preact";
import { useEffect, useReducer, useState } from "preact/hooks";
import { hub } from "../../apps/widget/src/hub.ts";
import { tr, useLang } from "../../apps/widget/src/i18n.ts";
import { BackIcon, DownIcon, ExpandIcon, HomeIcon, MoreIcon, PlusIcon, SearchIcon, UpIcon } from "../../apps/widget/src/icons.tsx";
import type { AddonViewProps } from "../../apps/widget/src/modules/types.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { clock, command, jfAct, useJellyfin } from "../jellyfin/store.ts";
import { MPV_ID, type MpvAction, type MpvState, type ShimState } from "./types.ts";
import "./mpv.css";

const request = (action: string, payload?: unknown) => hub.request<ShimState>(MPV_ID, action, payload, 15_000);

function useShim(): [ShimState | undefined, (s: ShimState) => void] {
  const [s, setS] = useState<ShimState>();
  useEffect(() => {
    const ask = () => (hub.status === "online" ? void request("state").then(setS, () => {}) : setS(undefined));
    const offs = [hub.on<ShimState>(MPV_ID, "state", setS), hub.onStatus(ask)];
    ask();
    return () => offs.forEach((off) => (off as (() => void) | undefined)?.());
  }, []);
  return [s, setS];
}

const PhotoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 8.5a2 2 0 0 1 2-2h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
    <circle cx="12" cy="12.5" r="3.4" />
  </svg>
);

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`.replace("-", "−"));

function Stepper({ label, value, less, more, onReset, changed }: { label: string; value: string; less(): void; more(): void; onReset(): void; changed: boolean }) {
  return (
    <div class="jfm-step">
      <span class="jfm-step-label">{label}</span>
      <button class="jf-key small" onClick={less} aria-label={tr(`${label}: less`, `${label} : moins`)}>
        <span class="jfm-minus" />
      </button>
      <button class={`jfm-step-value${changed ? " changed" : ""}`} disabled={!changed} onClick={onReset} aria-label={tr(`${label}: ${value}, tap to reset`, `${label} : ${value}, touche pour réinitialiser`)}>
        {value}
      </button>
      <button class="jf-key small" onClick={more} aria-label={tr(`${label}: more`, `${label} : plus`)}>
        <PlusIcon />
      </button>
    </div>
  );
}

function Tweaks({ mpv, run }: { mpv: MpvState; run(a: MpvAction, v?: number): void }) {
  const ms = (v: number) => tr(`${signed(v)} ms`, `${signed(v)} ms`);
  const tidy = (v: number) => Math.round(v * 100) / 100;
  return (
    <>
      <div class="jfm-steps">
        <Stepper label={tr("Speed", "Vitesse")} value={`${mpv.speed}×`} changed={mpv.speed !== 1} less={() => run("speed", tidy(mpv.speed - 0.1))} more={() => run("speed", tidy(mpv.speed + 0.1))} onReset={() => run("speed", 1)} />
        <Stepper label={tr("Subtitle delay", "Décalage des sous-titres")} value={ms(mpv.subDelay)} changed={mpv.subDelay !== 0} less={() => run("sub-delay", mpv.subDelay - 100)} more={() => run("sub-delay", mpv.subDelay + 100)} onReset={() => run("sub-delay", 0)} />
        <Stepper label={tr("Audio delay", "Décalage du son")} value={ms(mpv.audioDelay)} changed={mpv.audioDelay !== 0} less={() => run("audio-delay", mpv.audioDelay - 50)} more={() => run("audio-delay", mpv.audioDelay + 50)} onReset={() => run("audio-delay", 0)} />
        <Stepper label={tr("Subtitle size", "Taille des sous-titres")} value={tr(`${Math.round(mpv.subScale * 100)}%`, `${Math.round(mpv.subScale * 100)} %`)} changed={mpv.subScale !== 1} less={() => run("sub-scale", tidy(mpv.subScale - 0.1))} more={() => run("sub-scale", tidy(mpv.subScale + 0.1))} onReset={() => run("sub-scale", 1)} />
      </div>
      <div class="jf-actions">
        <button class="jf-btn" onClick={() => run("frame-back-step")}>
          {tr("Previous frame", "Image précédente")}
        </button>
        <button class="jf-btn" onClick={() => run("frame-step")}>
          {tr("Next frame", "Image suivante")}
        </button>
        <button class="jf-btn" onClick={() => run("stats")}>
          {tr("Stats", "Statistiques")}
        </button>
      </div>
      {mpv.chapters.length > 1 && (
        <div class="jf-seg jfm-chapters" role="group" aria-label={tr("Chapters", "Chapitres")}>
          {mpv.chapters.map((c, n) => (
            <button key={c.at} aria-pressed={n === mpv.chapter} class={n === mpv.chapter ? "on" : ""} onClick={() => run("chapter", n)}>
              {c.title} <small>{clock(c.at)}</small>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function ShimView({ Frame }: AddonViewProps) {
  useLang();
  const { toast } = useNav();
  const [s, setS] = useShim();
  const jf = useJellyfin();
  const [sure, setSure] = useState(false);
  const [busy, bump] = useReducer((n: number, d: number) => n + d, 0);
  const fail = (e: Error) => toast(e.message, "error");
  const act = (action: string, payload?: unknown) => {
    bump(1);
    request(action, payload)
      .then(setS, fail)
      .finally(() => bump(-1));
  };
  const run = (action: MpvAction, value?: number) => void hub.request(MPV_ID, "mpv", { action, value }).catch(fail);

  if (!s)
    return (
      <Frame>
        <div class="jf-empty">{tr("Waiting for the hub…", "En attente du hub…")}</div>
      </Frame>
    );
  const player = jf?.players.find((p) => p.deviceId === s.deviceId);
  const running = s.phase === "running";
  const key = (name: string, label: string, icon: ComponentChildren, cls = "") => (
    <button class={`jf-key ${cls}`} disabled={!player} aria-label={label} onClick={() => void command(name, undefined, s.deviceId).catch(fail)}>
      {icon}
    </button>
  );
  const status = !s.installed
    ? tr("Not installed on this PC", "Pas installé sur ce PC")
    : s.phase === "starting"
      ? tr("Starting…", "Démarrage…")
      : !running
        ? tr("Closed", "Fermé")
        : player
          ? player.now
            ? tr(`Playing ${player.now.title}`, `Lit ${player.now.title}`)
            : tr("Ready", "Prêt")
          : jf?.setup === "ok"
            ? tr("Running, but not seen on your server", "Ouvert, mais pas vu sur ton serveur")
            : tr("Running", "Ouvert");
  return (
    <Frame>
      <div class="jfm">
        <section class="jf-panel jfm-app">
          <div class="jfm-status">
            <h2>Jellyfin MPV Shim</h2>
            <strong role="status">{status}</strong>
            <small class="jf-soft">{[s.name, s.mpv?.video].filter(Boolean).join(" · ")}</small>
          </div>
          {!s.installed && <p class="jf-soft">{tr("Get it from the Jellyfin website (Clients), then come back here", "Récupère-le sur le site de Jellyfin (Clients), puis reviens ici")}</p>}
          {running && !player && jf?.setup === "ok" && <p class="jf-soft">{tr("Sign it in to the same server as EdgeFin to drive it from here", "Connecte-le au même serveur qu'EdgeFin pour le piloter d'ici")}</p>}
          <div class="jf-actions">
            {!running && s.installed && (
              <button class="jf-btn primary" disabled={!!busy || s.phase === "starting"} onClick={() => act("start")}>
                {tr("Start", "Démarrer")}
              </button>
            )}
            {player && jf && jf.target !== s.deviceId && (
              <button class="jf-btn primary" onClick={() => void jfAct("target", { player: s.deviceId }).catch(fail)}>
                {tr("Play on this PC", "Lire sur ce PC")}
              </button>
            )}
            {running && (
              <>
                <button class="jf-btn" disabled={!!busy} onClick={() => act("show")}>
                  {tr("Show window", "Afficher la fenêtre")}
                </button>
                <button
                  class={`jf-btn${sure ? " danger" : ""}`}
                  disabled={!!busy}
                  onBlur={() => setSure(false)}
                  onClick={() => {
                    if (sure) act("stop");
                    setSure(!sure);
                  }}
                >
                  {sure ? tr("Tap again to close", "Touche encore pour fermer") : tr("Close", "Fermer")}
                </button>
              </>
            )}
          </div>
        </section>

        <section class="jfm-remote" aria-label={tr("Remote", "Télécommande")}>
          <div class="jfm-side">
            {key("GoHome", tr("Home", "Accueil"), <HomeIcon />)}
            {key("GoToSearch", tr("Search", "Rechercher"), <SearchIcon />)}
          </div>
          <div class="jfm-pad">
            {key("MoveUp", tr("Up", "Haut"), <UpIcon />, "up")}
            {key("MoveLeft", tr("Left", "Gauche"), <DownIcon />, "left")}
            {key("Select", tr("OK", "OK"), "OK", "ok")}
            {key("MoveRight", tr("Right", "Droite"), <DownIcon />, "right")}
            {key("MoveDown", tr("Down", "Bas"), <DownIcon />, "down")}
          </div>
          <div class="jfm-side">
            {key("Back", player?.now ? tr("Back (stops the film)", "Retour (arrête le film)") : tr("Back", "Retour"), <BackIcon />)}
            {key("ToggleContextMenu", tr("Menu", "Menu"), <MoreIcon />)}
          </div>
          <div class="jfm-side">
            {key("ToggleFullscreen", tr("Full screen", "Plein écran"), <ExpandIcon />)}
            {key("TakeScreenshot", tr("Screenshot", "Capture d'écran"), <PhotoIcon />)}
          </div>
        </section>

        <section class="jf-panel jfm-mpv">
          <header class="jf-panel-head">
            <h2>{tr("mpv settings", "Réglages mpv")}</h2>
            {s.ours && s.link !== "external" && (
              <button class="jf-btn quiet" disabled={!!busy} onClick={() => act("link", { on: false })}>
                {tr("Remove the link", "Retirer la liaison")}
              </button>
            )}
          </header>
          {s.link === "on" && s.mpv && !s.mpv.idle ? (
            <Tweaks mpv={s.mpv} run={run} />
          ) : s.link === "off" ? (
            <div class="jfm-link">
              <p>
                {tr(
                  "Speed, subtitle and audio delay, subtitle size, chapters and frame by frame need a direct link with mpv.",
                  "La vitesse, le décalage des sous-titres et du son, la taille des sous-titres, les chapitres et l'image par image demandent une liaison directe avec mpv.",
                )}
              </p>
              <p class="jf-soft">{tr("Adds one line to MPV Shim's mpv.conf, and keeps a copy of your file next to it", "Ajoute une ligne au mpv.conf de MPV Shim, et garde une copie de ton fichier à côté")}</p>
              <button class="jf-btn primary" disabled={!!busy || !s.installed} onClick={() => act("link", { on: true })}>
                {tr("Set up the link", "Activer la liaison")}
              </button>
            </div>
          ) : (
            <p class="jf-soft">
              {s.link === "external"
                ? tr("MPV Shim uses a separate mpv: its settings cannot be reached from here", "MPV Shim utilise un mpv séparé : ses réglages ne sont pas accessibles d'ici")
                : s.restart
                  ? tr("Link set up: close MPV Shim and start it again", "Liaison activée : ferme MPV Shim puis démarre-le")
                  : tr("Play something on MPV Shim: its settings show here", "Lance une lecture sur MPV Shim : ses réglages s'affichent ici")}
            </p>
          )}
        </section>
      </div>
    </Frame>
  );
}
