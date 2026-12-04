import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { getLang, tr } from "../i18n.ts";
import type { Logger } from "../log.ts";
import { resourcePath } from "../runtime.ts";

export type TrayCommand =
  | "edit-launcher"
  | "edit-discord"
  | "edit-spotify"
  | "open-folder"
  | "open-logs"
  | "toggle-autostart"
  | "toggle-screen"
  | "lang-en"
  | "lang-fr"
  | "quit";

export interface TrayState {
  online: boolean;
  status: string;
  tooltip: string;
  autostart: boolean;
  /** The interface is shown on the XENEON EDGE by the hub's own window. */
  screen: boolean;
}

export interface Tray {
  update(state: Partial<TrayState>): void;
  /** Sends the menu labels again (language changed). */
  relabel(): void;
  /** A Windows notification from the tray icon. */
  notify(title: string, text: string): void;
  close(): void;
}

const labels = () => ({
  edit: tr("Edit apps…", "Modifier les applications…"),
  discord: tr("Discord settings…", "Configurer Discord…"),
  spotify: tr("Spotify settings…", "Configurer Spotify…"),
  folder: tr("Open the settings folder", "Ouvrir le dossier de configuration"),
  logs: tr("View logs", "Voir les journaux"),
  autostart: tr("Start with Windows", "Démarrer avec Windows"),
  screen: tr("Show on the XENEON EDGE (without iCUE)", "Afficher sur le XENEON EDGE (sans iCUE)"),
  language: tr("Language", "Langue"),
  langEn: "English",
  langFr: "Français",
  quit: tr("Quit Raidtech Edge Hub", "Quitter Raidtech Edge Hub"),
});

/**
 * Windows tray icon, implemented as a small PowerShell/WinForms helper (tray.ps1)
 * so the hub needs no native Node addon. Returns undefined when not on Windows.
 */
export function startTray(onCommand: (cmd: TrayCommand) => void, log: Logger): Tray | undefined {
  if (process.platform !== "win32") return undefined;
  const script = resourcePath("tray.ps1");
  let child: ChildProcess | undefined = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-WindowStyle", "Hidden", "-File", script],
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
  );

  const send = (msg: object) => {
    if (child?.stdin?.writable) child.stdin.write(JSON.stringify(msg) + "\n");
  };

  child.on("error", (err) => log.warn(`tray unavailable: ${err.message}`));
  child.on("exit", (code) => {
    if (child) log.warn(`tray helper exited (code ${code})`);
    child = undefined;
  });
  child.stderr?.on("data", (d) => log.warn(`tray: ${String(d).trim()}`));
  readline.createInterface({ input: child.stdout! }).on("line", (line) => {
    const cmd = line.trim() as TrayCommand;
    if (cmd) onCommand(cmd);
  });

  send({ labels: labels(), lang: getLang() });

  return {
    update: (state) => send(state),
    relabel: () => send({ labels: labels(), lang: getLang() }),
    notify: (title, text) => send({ balloon: { title, text } }),
    close() {
      const c = child;
      child = undefined;
      c?.stdin?.end(); // the helper removes its icon and exits when stdin closes
      setTimeout(() => c?.kill(), 1500).unref();
    },
  };
}
