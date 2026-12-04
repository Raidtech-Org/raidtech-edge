import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { LANGS, STORE_ID, UI_ID, UPDATE_ID, type DockLayout, type HubUpdateState, type Lang, type UiSettings } from "@raidtech/protocol";
import { useHubStatus, useNow } from "../hooks.ts";
import { hub, type HubStatus as Status } from "../hub.ts";
import { locale, tr, useLang } from "../i18n.ts";
import { CloseIcon, DownIcon, FolderIcon, ReloadIcon, UpIcon } from "../icons.tsx";
import { isEdge, pinnedEdges, setDockLayout, useModules, withPinned } from "../modules/registry.ts";
import type { WidgetModule } from "../modules/types.ts";
import { localText, usePackages } from "../packages.ts";
import { inHubWindow } from "../screen.ts";
import { useNav } from "./nav.ts";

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

/** The Raidtech Edge Hub logo (same drawing as resources/icon.svg), at the head of the control panel. */
function BrandMark() {
  return (
    <svg class="hub-panel-logo" viewBox="0 0 128 128" aria-hidden="true">
      <defs>
        <linearGradient id="hub-panel-logo-g" x1="0" x2="1" y1="0" y2="1">
          <stop stop-color="#7c5cff" />
          <stop offset="1" stop-color="#22d3ee" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="28" fill="#141823" />
      <rect x="18" y="44" width="92" height="40" rx="10" fill="none" stroke="url(#hub-panel-logo-g)" stroke-width="7" />
      <rect x="30" y="56" width="16" height="16" rx="4" fill="url(#hub-panel-logo-g)" />
      <rect x="56" y="56" width="16" height="16" rx="4" fill="url(#hub-panel-logo-g)" opacity=".7" />
      <rect x="82" y="56" width="16" height="16" rx="4" fill="url(#hub-panel-logo-g)" opacity=".45" />
    </svg>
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

  const busy = update && (update.phase === "checking" || update.phase === "downloading" || update.phase === "installing");
  const pct = Math.round((update?.progress ?? 0) * 100);

  let line: string;
  if (status !== "online") line = tr("Start Raidtech Edge Hub on your PC.", "Lance Raidtech Edge Hub sur ton PC.");
  else if (!update) line = tr("This hub cannot be updated from the Xeneon yet.", "Ce hub ne gère pas encore les mises à jour depuis le Xeneon.");
  else if (update.phase === "checking") line = tr("Checking for updates…", "Recherche d'une mise à jour…");
  else if (update.phase === "downloading") line = tr(`Downloading version ${update.latest}… ${pct} %`, `Téléchargement de la version ${update.latest}… ${pct} %`);
  else if (update.phase === "installing")
    line = tr("Installing… the hub restarts, the screen will reload.", "Installation… le hub redémarre, l'écran va se recharger.");
  else if (update.phase === "error") line = update.message ?? tr("Error", "Erreur");
  else if (update.available) line = tr(`Version ${update.latest} is available.`, `Version ${update.latest} disponible.`);
  else if (update.checkedAt)
    line = update.latest
      ? tr("Raidtech Edge Hub is up to date.", "Raidtech Edge Hub est à jour.")
      : tr("No version published yet.", "Aucune version publiée pour l'instant.");
  else line = tr("Not checked yet.", "Pas encore vérifié.");

  return (
    <div class="hub-panel-backdrop" onClick={onClose}>
      <div class="hub-panel" role="dialog" aria-label={tr("Control panel", "Panneau de contrôle")} onClick={(e) => e.stopPropagation()}>
        <div class="hub-panel-head">
          <BrandMark />
          <div class="hub-panel-title">
            <h2>{tr("Control panel", "Panneau de contrôle")}</h2>
            <span>Raidtech Edge Hub</span>
          </div>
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
            {update?.phase === "downloading" && (
              <div class="hub-progress">
                <span style={{ width: `${pct}%` }} />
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

          {status === "online" && settings?.dock && <ModulesSection layout={settings.dock} onChange={(dock) => change({ dock })} />}
        </div>
      </div>
    </div>
  );
}

/**
 * The modules in the dock: show or hide each one, move it up or down. Shared by every screen (saved by the hub).
 * Installed modules show their version; one that cannot run says why.
 */
function ModulesSection({ layout, onChange }: { layout: DockLayout; onChange(dock: DockLayout): void }) {
  const { ordered } = useModules();
  const packages = usePackages();
  const { toast } = useNav();
  const store = hub.hasModule(STORE_ID);
  const ids = ordered.map((m) => m.id);
  const pinned = pinnedEdges(layout);
  // Pinned Edges are kept explicitly once the layout is touched here (see DockLayout.pinned).
  const withIds = (next: Omit<DockLayout, "pinned">): DockLayout => ({ ...next, pinned });

  const commit = (next: DockLayout) => {
    setDockLayout(next); // at once
    onChange(next);
  };
  const move = (id: string, by: number) => {
    const i = ids.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const order = [...ids];
    [order[i], order[j]] = [order[j]!, order[i]!];
    commit(withIds({ order, hidden: layout.hidden }));
  };
  const show = (m: WidgetModule, on: boolean) =>
    commit(
      isEdge(m)
        ? withPinned(layout, m.id, on)
        : withIds({ order: ids, hidden: on ? layout.hidden.filter((x) => x !== m.id) : [...new Set([...layout.hidden, m.id])] }),
    );
  const storeAction = (action: "rescan" | "open-folder") =>
    hub
      .request(STORE_ID, action, undefined, 30_000)
      .then(() => action === "rescan" && toast(tr("Modules folder read again", "Dossier des modules relu")))
      .catch((e: Error) => toast(e.message, "error"));

  const broken = packages.filter((p) => p.error);

  return (
    <section class="cp-card cp-modules">
      <div class="cp-modules-head">
        <h3>{tr("Dock", "Dock")}</h3>
        {store && (
          <div class="cp-modules-tools">
            <button class="cp-icon-btn" onClick={() => storeAction("rescan")} aria-label={tr("Read the modules folder again", "Relire le dossier des modules")}>
              <ReloadIcon />
            </button>
            <button class="cp-icon-btn" onClick={() => storeAction("open-folder")} aria-label={tr("Open the modules folder on the PC", "Ouvrir le dossier des modules sur le PC")}>
              <FolderIcon />
            </button>
          </div>
        )}
      </div>
      <div class="cp-mod-list">
        {ordered.map((m, i) => {
          const pkg = m.source === "installed" ? packages.find((p) => p.id === m.id) : undefined;
          const on = m.required || (isEdge(m) ? pinned.includes(m.id) : !layout.hidden.includes(m.id));
          return (
            <div key={m.id} class={`cp-mod${on ? "" : " off"}`}>
              <span class="cp-mod-icon">
                <m.icon />
              </span>
              <div class="cp-row-text">
                <strong>{m.name}</strong>
                <small>
                  {pkg
                    ? (isEdge(m) ? `Edge · v${pkg.version}` : tr(`Installed · v${pkg.version}`, `Installé · v${pkg.version}`)) +
                      (pkg.overrides ? tr(" · replaces the built-in one", " · remplace celui intégré") : "") +
                      (isEdge(m) && !on ? tr(" · in the Edges app", " · dans l'app Edges") : "")
                    : tr("Built-in", "Intégré")}
                </small>
              </div>
              <button class="cp-icon-btn" disabled={i === 0} onClick={() => move(m.id, -1)} aria-label={tr(`Move ${m.name} up`, `Monter ${m.name}`)}>
                <UpIcon />
              </button>
              <button class="cp-icon-btn" disabled={i === ordered.length - 1} onClick={() => move(m.id, 1)} aria-label={tr(`Move ${m.name} down`, `Descendre ${m.name}`)}>
                <DownIcon />
              </button>
              {m.required ? (
                <span class="cp-mod-fixed">{tr("Always", "Toujours")}</span>
              ) : (
                <Switch
                  on={on}
                  label={isEdge(m) ? tr(`Pin ${m.name} to the dock`, `Épingler ${m.name} au dock`) : tr(`Show ${m.name} in the dock`, `Afficher ${m.name} dans le dock`)}
                  onChange={(v) => show(m, v)}
                />
              )}
            </div>
          );
        })}
        {broken.map((p) => (
          <div key={`err:${p.id}`} class="cp-mod error">
            <span class="cp-mod-icon">!</span>
            <div class="cp-row-text">
              <strong>{localText(p.name) || p.id}</strong>
              <small>{p.error}</small>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
