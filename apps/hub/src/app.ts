import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { HUB_PORT, type UiSettings } from "@raidtech/protocol";
import { isAutostartEnabled, setAutostart } from "./autostart.ts";
import { consoleSink, createLogger, fileSink, type Logger } from "./log.ts";
import type { HubModule } from "./module.ts";
import { createDiscordModule } from "./modules/discord/index.ts";
import { createLauncherModule } from "./modules/launcher/index.ts";
import { createMediaModule } from "./modules/media/index.ts";
import { createSystemModule } from "./modules/system/index.ts";
import { createUiModule, type UiSettingsSource } from "./modules/ui/index.ts";
import { createUpdateModule } from "./modules/update/index.ts";
import { isInstalledCopy, launchDetached } from "./install.ts";
import { dataDir } from "./paths.ts";
import { getLang, getSetting, loadLang, onLangChange, saveSetting, setLang, tr } from "./i18n.ts";
import { isExe, uiDir } from "./runtime.ts";
import { isIcueInstalled, startScreen, type EdgeScreen } from "./screen/index.ts";
import { startHub } from "./server.ts";
import { startTray, type TrayCommand } from "./tray/index.ts";
import { VERSION } from "./version.ts";

/** Exit code when another hub already listens on the port (the supervisor must not restart). */
export const EXIT_ALREADY_RUNNING = 3;

/** Imports a third-party module file. The executable cannot import() files: it requires them (ESM works too). */
async function loadFile(entry: string): Promise<{ default?: unknown }> {
  if (isExe()) return createRequire(entry)(entry);
  return import(pathToFileURL(entry).href);
}

/**
 * Third-party modules: <dataDir>/modules/<name>/index.js (or .mjs), default export = HubModule
 * or a factory returning one. They run with the hub's privileges: only install code you trust.
 */
async function loadExternalModules(dir: string, log: Logger): Promise<HubModule[]> {
  if (!fs.existsSync(dir)) return [];
  const found: HubModule[] = [];
  for (const name of fs.readdirSync(dir)) {
    const entry = ["index.js", "index.mjs"].map((f) => path.join(dir, name, f)).find((f) => fs.existsSync(f));
    if (!entry) continue;
    try {
      const mod = await loadFile(entry);
      const value = typeof mod.default === "function" ? await mod.default() : mod.default;
      if (value?.info?.id && typeof value.handle === "function") {
        found.push(value as HubModule);
        log.info(`external module found: ${name}`);
      } else {
        log.warn(`${entry}: default export is not a HubModule`);
      }
    } catch (err) {
      log.error(`cannot load external module ${entry}:`, err);
    }
  }
  return found;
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

  // Settings changed from the control panel on the Edge (or the tray): every widget is told.
  const settingsListeners = new Set<(s: UiSettings) => void>();
  const uiSettings = (): UiSettings => ({ blockMouse, ...(autostart === undefined ? {} : { autostart }) });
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
      if (patch.autostart !== undefined && patch.autostart !== autostart) await changeAutostart(patch.autostart);
    },
    onChange(fn) {
      settingsListeners.add(fn);
      return () => void settingsListeners.delete(fn);
    },
  };

  const modules: HubModule[] = [
    createUiModule(uiDir(), undefined, settings),
    createLauncherModule(),
    createSystemModule(),
    createDiscordModule(),
    createMediaModule(),
    createUpdateModule({
      current: VERSION,
      canInstall: isExe() && isInstalledCopy(),
      reason: () =>
        !isExe()
          ? tr("Development mode: update with git pull", "Mode développement : mets à jour avec git pull")
          : tr("Portable copy: download the new exe from GitHub", "Version portable : télécharge le nouvel exe sur GitHub"),
      launch: (file) => launchDetached(file),
    }),
    ...(await loadExternalModules(path.join(home, "modules"), log)),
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

  let hub;
  try {
    hub = await startHub({
      port: HUB_PORT,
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
      log.error(`port ${HUB_PORT} already in use: is another Raidtech Edge Hub already running?`);
      process.exit(EXIT_ALREADY_RUNNING);
    }
    throw err;
  }

  // The interface on the XENEON EDGE in the hub's own window (no iCUE needed). Until the user picks in the tray menu:
  // on without iCUE, off when iCUE is installed (they use the iCUE widget, the window would cover it).
  const saved = getSetting<unknown>("edgeScreen", undefined);
  let screenOn = typeof saved === "boolean" ? saved : !isIcueInstalled();
  if (typeof saved !== "boolean")
    log.info(`interface on the XENEON EDGE: ${screenOn ? "on (iCUE not installed)" : "off (iCUE installed: iCUE widget)"}`);
  const setScreen = (on: boolean) => {
    screen?.close();
    screen = on
      ? startScreen({ url: `http://localhost:${HUB_PORT}/m/ui/index.html`, dataDir: home, blockMouse, log: log.child("screen") })
      : undefined;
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
