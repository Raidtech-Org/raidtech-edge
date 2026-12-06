import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { LANGS, STORE_ID, UI_ID, UPDATE_ID, type HubUpdateState, type Lang, type UiSettings } from "@raidtech/protocol";
import { useHubStatus, useNow } from "../hooks.ts";
import { hub, type HubStatus as Status } from "../hub.ts";
import { locale, tr, useLang } from "../i18n.ts";
import { CloseIcon, FolderIcon, ReloadIcon } from "../icons.tsx";
import { IslandSettingsCard } from "../islands/Settings.tsx";
import { inHubWindow } from "../screen.ts";
import { useNav } from "./nav.ts";
import { ReleaseNotes } from "./ReleaseNotes.tsx";

const statusText = (s: Status) =>
  s === "online" ? tr("Connected", "Connecté") : s === "connecting" ? tr("Connecting…", "Connexion…") : tr("Not connected", "Non connecté");

const LANG_NAMES: Record<Lang, string> = { en: "English", fr: "Français" };

/** Update state of Raidtech Edge Hub (undefined while offline or if the hub has no update module). */
function useUpdateState() {
  const status = useHubStatus();
  const [state, setState] = useState<HubUpdateState>();
  const supported = status === "online" && hub.hasModule(UPDATE_ID);
  useEffect(() => {
    if (!supported) return setState(undefined);
    hub.request<HubUpdateState>(UPDATE_ID, "state").then(setState, () => {});
    return hub.on<HubUpdateState>(UPDATE_ID, "state", setState);
  }, [supported]);
  return state;
}

/** Bottom of the dock: the time, next to the Raidtech Edge Hub status (opens the control panel). */
export function DockFooter() {
  const status = useHubStatus();
  const now = useNow(1000);
  const update = useUpdateState();
  const { toast } = useNav();
  const [open, setOpen] = useState(false);

  // Reloaded after an update (see hub.ts): say so once the new hub is here.
  useEffect(() => {
    if (status !== "online") return;
    let from: string | null = null;
    try {
      from = sessionStorage.getItem("raidtech:updated-from");
      sessionStorage.removeItem("raidtech:updated-from");
    } catch {
      /* ignore */
    }
    if (from) toast(tr(`Raidtech Edge Hub updated: ${from} → ${hub.hubVersion}`, `Raidtech Edge Hub mis à jour : ${from} → ${hub.hubVersion}`));
  }, [status]);

  const badge = update?.available || update?.phase === "downloading" || update?.phase === "installing";

  return (
    <>
      <button class={`dock-foot${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} aria-label={`Raidtech Edge Hub: ${statusText(status)}`}>
        <span class="dock-time">{/* 24 h: "02:21 AM" does not fit the narrow dock. */}
          {now.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</span>
        <span class={`hub-dot ${status}`}>{badge && <span class="hub-dot-badge" />}</span>
      </button>
      {open && <HubPanel status={status} update={update} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Hub settings shown in the control panel (undefined while offline or on hubs older than 0.9). */
function useUiSettings() {
  const status = useHubStatus();
  const [settings, setSettings] = useState<UiSettings>();
  useEffect(() => {
    if (status !== "online") return setSettings(undefined);
    hub.request<UiSettings>(UI_ID, "settings").then(setSettings, () => setSettings(undefined));
    return hub.on<UiSettings>(UI_ID, "settings", setSettings);
  }, [status]);
  return [settings, setSettings] as const;
}

function Switch({ on, onChange, label }: { on: boolean; onChange(on: boolean): void; label: string }) {
  return (
    <button class={`cp-switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function SettingRow({ title, desc, children }: { title: string; desc?: string; children: ComponentChildren }) {
  return (
    <div class="cp-row">
      <div class="cp-row-text">
        <strong>{title}</strong>
        {desc && <small>{desc}</small>}
      </div>
      {children}
    </div>
  );
}

/** The control panel, opened from the time at the bottom of the dock: Raidtech Edge Hub, updates and settings. */
function HubPanel({ status, update, onClose }: { status: Status; update?: HubUpdateState; onClose(): void }) {
  const { toast } = useNav();
  const lang = useLang();
  const [settings, setSettings] = useUiSettings();
  const act = (action: "check" | "install") =>
    hub.request(UPDATE_ID, action, undefined, action === "check" ? 20_000 : 5000).catch((e: Error) => toast(e.message, "error"));
  const pickLang = (l: Lang) => l !== lang && hub.request(UI_ID, "set-lang", { lang: l }).catch((e: Error) => toast(e.message, "error"));
  const change = (patch: Partial<UiSettings>) => {
    if (settings) setSettings({ ...settings, ...patch }); // at once: the hub confirms (or corrects) right after
    hub
      .request<UiSettings>(UI_ID, "set-settings", patch, 10_000)
      .then(setSettings)
      .catch((e: Error) => {
        toast(e.message, "error");
        hub.request<UiSettings>(UI_ID, "settings").then(setSettings, () => {});
      });
  };

  const storeAction = (action: "rescan" | "open-folder") =>
    hub
      .request(STORE_ID, action, undefined, 30_000)
      .then(() => action === "rescan" && toast(tr("Modules folder read again", "Dossier des modules relu")))
      .catch((e: Error) => toast(e.message, "error"));

  const busy = update && (update.phase === "checking" || update.phase === "downloading" || update.phase === "installing");
  const pct = Math.round((update?.progress ?? 0) * 100);

  let line: string;
  if (status !== "online") line = tr("Start Raidtech Edge Hub on your PC", "Lance Raidtech Edge Hub sur ton PC");
  else if (!update) line = tr("This hub cannot be updated from the Xeneon yet", "Ce hub ne gère pas encore les mises à jour depuis le Xeneon");
  else if (update.phase === "checking") line = tr("Checking for updates…", "Recherche d'une mise à jour…");
  else if (update.phase === "downloading") line = tr(`Downloading version ${update.latest}… ${pct} %`, `Téléchargement de la version ${update.latest}… ${pct} %`);
  else if (update.phase === "installing")
    line = tr("Installing… the hub restarts, the screen will reload", "Installation… le hub redémarre, l'écran va se recharger");
  else if (update.phase === "error") line = update.message ?? tr("Error", "Erreur");
  else if (update.available) line = tr(`Version ${update.latest} is available`, `Version ${update.latest} disponible`);
  else if (update.checkedAt)
    line = update.latest
      ? tr("Raidtech Edge Hub is up to date", "Raidtech Edge Hub est à jour")
      : tr("No version published yet", "Aucune version publiée pour l'instant");
  else line = tr("Not checked yet", "Pas encore vérifié");

  return (
    <div class="hub-panel-backdrop" onClick={onClose}>
      <div class="hub-panel" role="dialog" aria-label={tr("Control panel", "Panneau de contrôle")} onClick={(e) => e.stopPropagation()}>
        <div class="hub-panel-head">
          <h2>{tr("Control panel", "Panneau de contrôle")}</h2>
          <button class="hub-panel-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
            <CloseIcon />
          </button>
        </div>

        <div class="cp-body">
          <section class="cp-card cp-hub-card">
            <div class="cp-hub">
              <span class={`hub-dot ${status}`} />
              <div>
                <strong>Raidtech Edge Hub</strong>
                <small>
                  {statusText(status)}
                  {status === "online" && hub.hubVersion && ` · v${hub.hubVersion}`}
                </small>
              </div>
            </div>

            <p class={`hub-panel-line${update?.phase === "error" ? " error" : ""}`}>{line}</p>
            {update?.available && update.notes && <ReleaseNotes notes={update.notes} lang={lang} />}
            {/* Up to date: what the running version brought, instead of an empty card. */}
            {update && !update.available && update.phase === "idle" && update.currentNotes && (
              <ReleaseNotes notes={[update.currentNotes]} lang={lang} installed />
            )}
            {update?.phase === "downloading" && (
              <div class="hub-progress">
                <span style={{ transform: `scaleX(${pct / 100})` }} />
              </div>
            )}

            {update && status === "online" && (
              <div class="hub-panel-actions">
                {update.available && update.canInstall && (
                  <button class="hub-panel-btn primary" disabled={!!busy} onClick={() => act("install")}>
                    {tr(`Update to ${update.latest}`, `Mettre à jour vers ${update.latest}`)}
                  </button>
                )}
                <button class="hub-panel-btn" disabled={!!busy} onClick={() => act("check")}>
                  {tr("Check for updates", "Rechercher une mise à jour")}
                </button>
                {update.available && !update.canInstall && update.reason && <p class="hub-panel-note">{update.reason}</p>}
              </div>
            )}
          </section>

          {status === "online" && (
            <section class="cp-card cp-settings">
              <h3>{tr("Settings", "Paramètres")}</h3>
              <SettingRow title={tr("Language", "Langue")}>
                <div class="hub-seg" role="radiogroup" aria-label={tr("Language", "Langue")}>
                  {LANGS.map((l) => (
                    <button key={l} role="radio" aria-checked={lang === l} class={lang === l ? "on" : ""} onClick={() => pickLang(l)}>
                      {LANG_NAMES[l]}
                    </button>
                  ))}
                </div>
              </SettingRow>
              {settings && inHubWindow() && (
                <SettingRow
                  title={tr("Keep the mouse off the Xeneon", "Bloquer la souris hors du Xeneon")}
                  desc={tr(
                    "The cursor stops at the edge of the screen. Touch still works.",
                    "Le curseur s'arrête au bord de l'écran. Le tactile fonctionne toujours.",
                  )}
                >
                  <Switch
                    on={settings.blockMouse}
                    label={tr("Keep the mouse off the Xeneon", "Bloquer la souris hors du Xeneon")}
                    onChange={(on) => change({ blockMouse: on })}
                  />
                </SettingRow>
              )}
              {settings && (
                <SettingRow
                  title={tr("Lite mode", "Mode léger")}
                  desc={tr(
                    "Lighter on the graphics card: no blur, no looping animations. Try it if the Xeneon lags or freezes.",
                    "Plus léger pour la carte graphique : sans flou ni animations en boucle. À essayer si le Xeneon rame ou se fige.",
                  )}
                >
                  <Switch on={settings.lite === true} label={tr("Lite mode", "Mode léger")} onChange={(on) => change({ lite: on })} />
                </SettingRow>
              )}
              {hub.hasModule(STORE_ID) && (
                <SettingRow
                  title={tr("Edges folder", "Dossier des Edges")}
                  desc={tr("Modules installed by hand on the PC", "Modules installés à la main sur le PC")}
                >
                  <div class="cp-tools">
                    <button class="cp-icon-btn" onClick={() => storeAction("rescan")} aria-label={tr("Read the modules folder again", "Relire le dossier des modules")}>
                      <ReloadIcon />
                    </button>
                    <button class="cp-icon-btn" onClick={() => storeAction("open-folder")} aria-label={tr("Open the modules folder on the PC", "Ouvrir le dossier des modules sur le PC")}>
                      <FolderIcon />
                    </button>
                  </div>
                </SettingRow>
              )}
              {settings?.autostart !== undefined && (
                <SettingRow title={tr("Start with Windows", "Démarrer avec Windows")}>
                  <Switch
                    on={settings.autostart}
                    label={tr("Start with Windows", "Démarrer avec Windows")}
                    onChange={(on) => change({ autostart: on })}
                  />
                </SettingRow>
              )}
            </section>
          )}
          {status === "online" && settings?.islands && <IslandSettingsCard onClose={onClose} />}
        </div>
      </div>
    </div>
  );
}
