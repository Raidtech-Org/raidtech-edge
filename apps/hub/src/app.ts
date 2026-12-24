import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DOCK_SLOTS, HUB_PORT, cleanIslandSettings, type DockLayout, type UiSettings } from "@raidtech/protocol";
import { isAutostartEnabled, setAutostart } from "./autostart.ts";
import { consoleSink, createLogger, fileSink } from "./log.ts";
import type { HubModule } from "./module.ts";
import { createLauncherModule } from "./modules/launcher/index.ts";
import { createMediaModule } from "./modules/media/index.ts";
import { createSystemModule } from "./modules/system/index.ts";
import { createStoreModule } from "./modules/store/index.ts";
import { createUiModule, type UiSettingsSource } from "./modules/ui/index.ts";
import { createUpdateModule } from "./modules/update/index.ts";
import { isInstalledCopy, launchDetached } from "./install.ts";
import { dataDir } from "./paths.ts";
import { getLang, getSetting, loadLang, onLangChange, saveSetting, setLang, tr } from "./i18n.ts";
import { isExe, uiDir } from "./runtime.ts";
import { installHubSdk } from "./sdk.ts";
import { createScreenAside } from "./screen/aside.ts";
import { isIcueInstalled, startScreen, type EdgeScreen } from "./screen/index.ts";
import { createScreenWindows } from "./screen/windows.ts";
import { startHub } from "./server.ts";
import { startTray, type TrayCommand } from "./tray/index.ts";
import { VERSION } from "./version.ts";

/** Exit code when another hub already listens on the port (the supervisor must not restart). */
export const EXIT_ALREADY_RUNNING = 3;

/** The dock layout saved in settings.json or sent by the Edge, cleaned (ids only, no duplicates). */
export function readDock(v: unknown): DockLayout {
  const ids = (x: unknown) =>
    Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(s)))].slice(0, 64) : [];
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    order: ids(o.order),
    hidden: ids(o.hidden),
    ...(Array.isArray(o.pinned) ? { pinned: ids(o.pinned) } : {}),
    ...(Array.isArray(o.slots) ? { slots: ids(o.slots).slice(0, DOCK_SLOTS) } : {}),
    ...(Array.isArray(o.edges) ? { edges: ids(o.edges) } : {}),
  };
}

/** Modules already brought back from the Store after they left the exe (done once each). */
const movedToStore = (): string[] => {
  const v = getSetting<unknown>("movedToStore", []);
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
};

/**
 * Discord was built in until 0.10: whoever had set it up gets it installed from the Store by itself (its settings
 * stayed in modules-data\discord), once.
 */
function modulesToBringBack(home: string): string[] {
  if (movedToStore().includes("discord")) return [];
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(home, "modules-data", "discord", "discord.json"), "utf8"));
    return typeof cfg?.clientId === "string" && cfg.clientId.trim() ? ["discord"] : [];
  } catch {
    return [];
  }
}

/** Open a file or folder for the user, detached from the hub. */
function open(program: string, target: string) {
  spawn(program, [target], { detached: true, stdio: "ignore" }).unref();
}

export interface RunOptions {
  /** No tray icon (tests, headless). */
  noTray?: boolean;
  /** Just installed or updated: say so with a Windows notification. */
  installed?: "install" | "update";
}

export async function runHub(opts: RunOptions = {}) {
  const home = dataDir();
  fs.mkdirSync(home, { recursive: true });
  const logFile = path.join(home, "hub.log");
  const log = createLogger("hub", isExe() ? [fileSink(logFile)] : [consoleSink, fileSink(logFile)]);
  log.info(`Raidtech Edge Hub v${VERSION}${isExe() ? ` (${process.execPath})` : ""} — data: ${home}`);
  log.info(`language: ${loadLang(home)}`);

  let tray: ReturnType<typeof startTray>;
  let autostart: boolean | undefined;
  let screen: EdgeScreen | undefined;
  let blockMouse = getSetting<unknown>("blockMouse", false) === true;
  let dock = readDock(getSetting<unknown>("dock", undefined));
  let lite = getSetting<unknown>("lite", false) === true;
  let islands = cleanIslandSettings(getSetting<unknown>("islands", undefined));

  // Settings changed from the control panel on the Edge (or the tray): every widget is told.
  const settingsListeners = new Set<(s: UiSettings) => void>();
  const uiSettings = (): UiSettings => ({ blockMouse, dock, lite, islands, ...(autostart === undefined ? {} : { autostart }) });
  const settingsChanged = () => {
    const s = uiSettings();
    for (const fn of settingsListeners) fn(s);
  };
  const changeAutostart = async (on: boolean) => {
    try {
      await setAutostart(on);
      autostart = await isAutostartEnabled();
      log.info(`start with Windows: ${autostart ? "on" : "off"}`);
      tray?.update({ autostart });
    } catch (err) {
      log.error("cannot change autostart:", err);
    }
    settingsChanged();
  };
  const settings: UiSettingsSource = {
    get: uiSettings,
    async set(patch) {
      if (patch.blockMouse !== undefined && patch.blockMouse !== blockMouse) {
        blockMouse = patch.blockMouse;
        saveSetting("blockMouse", blockMouse);
        log.info(`mouse on the XENEON EDGE: ${blockMouse ? "blocked (touch only)" : "allowed"}`);
        screen?.setBlockMouse(blockMouse);
        settingsChanged();
      }
      if (patch.lite !== undefined && patch.lite !== lite) {
        lite = patch.lite;
        saveSetting("lite", lite);
        log.info(`lite mode: ${lite ? "on" : "off"}`);
        settingsChanged();
      }
      if (patch.islands !== undefined) {
        islands = cleanIslandSettings({ ...islands, ...patch.islands });
        saveSetting("islands", islands);
        log.info(`islands: ${JSON.stringify(islands)}`);
        settingsChanged();
      }
      if (patch.dock !== undefined) {
        dock = readDock(patch.dock);
        saveSetting("dock", dock);
        settingsChanged();
      }
      if (patch.autostart !== undefined && patch.autostart !== autostart) await changeAutostart(patch.autostart);
    },
    onChange(fn) {
      settingsListeners.add(fn);
      return () => void settingsListeners.delete(fn);
    },
  };

  // Installed modules (<dataDir>\modules) share the hub's language and helpers, and may replace a built-in one.
  // An Edge can step the window on the XENEON EDGE aside for another program's own window (CockpitSwap).
  const aside = createScreenAside(log.child("screen"));
  // ... or put any program's window there, full screen, and back.
  const windows = createScreenWindows(aside.api, log.child("screen"));
  installHubSdk(VERSION, aside.api, windows.api);
  // Built in: Home, Apps, Media, System (and the Store). Discord and the others come from the Store.
  const builtins: Record<string, () => HubModule> = {
    launcher: createLauncherModule,
    system: createSystemModule,
    media: createMediaModule,
  };
  const store = createStoreModule({
    dir: path.join(home, "modules"),
    dataDir: path.join(home, "modules-data"),
    hubVersion: VERSION,
    log: log.child("store"),
    builtins,
    catalog: {},
    autoInstall: { ids: modulesToBringBack(home), done: (id) => saveSetting("movedToStore", [...new Set([...movedToStore(), id])]) },
  });
  const installed = await store.loadAll();

  const modules: HubModule[] = [
    createUiModule(uiDir(), undefined, settings),
    ...Object.entries(builtins)
      .filter(([id]) => !installed.replaces.has(id))
      .map(([, make]) => make()),
    store,
    createUpdateModule({
      current: VERSION,
      canInstall: isExe() && isInstalledCopy(),
      reason: () =>
        !isExe()
          ? tr("Development mode: update with git pull", "Mode développement : mets à jour avec git pull")
          : tr("Portable copy: download the new exe from GitHub", "Version portable : télécharge le nouvel exe sur GitHub"),
      launch: (file) => launchDetached(file),
    }),
    ...installed.modules,
  ];

  let clients = 0;
  const describe = (n: number) => ({
    online: n > 0,
    status:
      n > 0
        ? tr(`Connected · ${n} widget${n > 1 ? "s" : ""}`, `Connecté · ${n} widget${n > 1 ? "s" : ""}`)
        : tr("Waiting for the widget…", "En attente du widget…"),
    tooltip: `Raidtech Edge Hub · ${n > 0 ? tr("connected", "connecté") : tr("waiting", "en attente")}`,
  });

  // RAIDTECH_HUB_PORT: a second hub for development next to the installed one (open the interface with ?hub=<port>).
  const port = Number(process.env.RAIDTECH_HUB_PORT) || HUB_PORT;
  let hub;
  try {
    hub = await startHub({
      port,
      version: VERSION,
      dataDir: home,
      modules,
      log,
      onClientsChanged: (n) => {
        clients = n;
        tray?.update(describe(n));
      },
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EADDRINUSE") {
      log.error(`port ${port} already in use: is another Raidtech Edge Hub already running?`);
      process.exit(EXIT_ALREADY_RUNNING);
    }
    throw err;
  }
  store.attach(hub);

  // The interface on the XENEON EDGE in the hub's own window (no iCUE needed). Until the user picks in the tray menu:
  // on without iCUE, off when iCUE is installed (they use the iCUE widget, the window would cover it).
  const saved = getSetting<unknown>("edgeScreen", undefined);
  let screenOn = typeof saved === "boolean" ? saved : !isIcueInstalled();
  if (typeof saved !== "boolean")
    log.info(`interface on the XENEON EDGE: ${screenOn ? "on (iCUE not installed)" : "off (iCUE installed: iCUE widget)"}`);
  const setScreen = (on: boolean) => {
    screen?.close();
    screen = on
      ? startScreen({
          url: `http://localhost:${port}/m/ui/index.html`,
          dataDir: home,
          blockMouse,
          onSwipeBack: () => aside.swiped(),
          onWindowEvent: (e) => windows.event(e),
          onRestart: () => windows.restarted(),
          log: log.child("screen"),
        })
      : undefined;
    windows.attach(screen);
    aside.attach(screen);
  };

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    log.info("shutting down…");
    screen?.close();
    tray?.close();
    await hub.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (opts.noTray) return;
  setScreen(screenOn);
  const onCommand = async (cmd: TrayCommand) => {
    switch (cmd) {
      case "edit-launcher":
        return open("notepad.exe", path.join(home, "modules-data", "launcher", "launcher.json"));
      case "edit-discord":
        return open("notepad.exe", path.join(home, "modules-data", "discord", "discord.json"));
      case "edit-spotify":
        return open("notepad.exe", path.join(home, "modules-data", "media", "spotify.json"));
      case "open-folder":
        return open("explorer.exe", home);
      case "open-logs":
        return open("notepad.exe", logFile);
      case "toggle-autostart":
        return changeAutostart(!autostart);
      case "toggle-screen":
        screenOn = !screenOn;
        saveSetting("edgeScreen", screenOn);
        log.info(`interface on the XENEON EDGE: ${screenOn ? "on" : "off"}`);
        setScreen(screenOn);
        tray?.update({ screen: screenOn });
        return;
      case "lang-en":
      case "lang-fr":
        setLang(cmd === "lang-fr" ? "fr" : "en");
        return;
      case "quit":
        return shutdown();
    }
  };
  tray = startTray(onCommand, log);
  autostart = await isAutostartEnabled();
  settingsChanged();
  tray?.update({ ...describe(clients), autostart, screen: screenOn });
  onLangChange((lang) => {
    log.info(`language: ${lang}`);
    tray?.relabel();
    windows.relabel();
    tray?.update(describe(clients));
  });
  if (opts.installed) {
    tray?.notify(
      opts.installed === "update"
        ? tr(`Raidtech Edge Hub ${VERSION} installed`, `Raidtech Edge Hub ${VERSION} installé`)
        : tr("Raidtech Edge Hub is installed", "Raidtech Edge Hub est installé"),
      tr(
        "It runs in the background (icon here) and starts with Windows. Right-click for settings.",
        "Il tourne en arrière-plan (icône ici) et démarre avec Windows. Clic droit pour les réglages.",
      ),
    );
  }
}
