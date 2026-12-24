/**
 * Per-user installation of the executable (no admin rights, nothing outside the user profile):
 *   %LOCALAPPDATA%\Programs\Raidtech Edge Hub\RaidtechEdgeHub.exe   the hub
 *   HKCU\...\Run\RaidtechEdgeHub                                     start with Windows
 *   Start menu shortcut + HKCU\...\Uninstall\RaidtechEdgeHub          "Apps" in Windows settings
 * User data (%APPDATA%\RaidtechEdge) is never touched.
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { reg, setAutostart } from "./autostart.ts";
import { tr } from "./i18n.ts";
import type { Logger } from "./log.ts";
import { dataDir } from "./paths.ts";
import { recoverPlacedWindow } from "./screen/index.ts";
import { VERSION } from "./version.ts";

export const APP_NAME = "Raidtech Edge Hub";
export const EXE_NAME = "RaidtechEdgeHub.exe";
const UNINSTALL_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\RaidtechEdgeHub";

const localAppData = () => process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
const appData = () => process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");

export const installDir = () => path.join(localAppData(), "Programs", APP_NAME);
export const installedExe = () => path.join(installDir(), EXE_NAME);
const shortcutPath = () => path.join(appData(), "Microsoft", "Windows", "Start Menu", "Programs", `${APP_NAME}.lnk`);

const samePath = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
export const isInstalledCopy = () => samePath(process.execPath, installedExe());

const run = (file: string, args: string[], env?: Record<string, string>) =>
  new Promise<boolean>((resolve) =>
    execFile(file, args, { windowsHide: true, env: { ...process.env, ...env } }, (err) => resolve(!err)),
  );

/** PowerShell with values passed through the environment (no quoting issues with paths). */
const powershell = (script: string, env: Record<string, string>) =>
  run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], env);

/** A Windows message box, without waiting for it. */
export function messageBox(text: string, title = APP_NAME, error = false) {
  spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show($env:RT_TEXT, $env:RT_TITLE, 'OK', '${error ? "Error" : "Information"}')`,
    ],
    { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, RT_TEXT: text, RT_TITLE: title } },
  ).unref();
}

/**
 * Starts a program that must outlive this process and its supervisor. PowerShell starts it and exits
 * at once, so it is not in our process tree: `taskkill /T` (stopOtherInstances) leaves it alone.
 */
export function launchDetached(file: string, args: string[] = []) {
  return powershell(
    "Start-Process -FilePath $env:RT_EXE" + (args.length ? " -ArgumentList $env:RT_ARGS" : ""),
    { RT_EXE: file, RT_ARGS: args.join(" ") },
  );
}

/** Stops every other running RaidtechEdgeHub.exe (supervisor and hub), so the exe can be replaced. */
export async function stopOtherInstances() {
  await run("taskkill.exe", ["/F", "/T", "/IM", EXE_NAME, "/FI", `PID ne ${process.pid}`]);
}

async function copyWithRetry(from: string, to: string) {
  for (let i = 0; ; i++) {
    try {
      fs.copyFileSync(from, to);
      return;
    } catch (err) {
      if (i >= 20) throw err;
      await new Promise((r) => setTimeout(r, 300)); // the old exe may still be closing
    }
  }
}

/** Installs (or updates) this exe for the current user. */
export async function install(log: Logger): Promise<"install" | "update"> {
  const target = installedExe();
  const kind = fs.existsSync(target) ? "update" : "install";
  log.info(`${kind} ${VERSION} from ${process.execPath} to ${target}`);
  await stopOtherInstances();
  fs.mkdirSync(installDir(), { recursive: true });
  await copyWithRetry(process.execPath, target);

  await setAutostart(true, [target]);
  const lnk = await powershell(
    "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:RT_LNK); $s.TargetPath = $env:RT_EXE; " +
      "$s.WorkingDirectory = $env:RT_DIR; $s.Description = 'Raidtech Edge Hub'; $s.Save()",
    { RT_LNK: shortcutPath(), RT_EXE: target, RT_DIR: installDir() },
  );
  if (!lnk) log.warn("cannot create the Start menu shortcut");

  const sizeKb = Math.round(fs.statSync(target).size / 1024);
  const values: [string, string, string][] = [
    ["DisplayName", "REG_SZ", APP_NAME],
    ["DisplayVersion", "REG_SZ", VERSION],
    ["Publisher", "REG_SZ", "Raidtech"],
    ["DisplayIcon", "REG_SZ", target],
    ["InstallLocation", "REG_SZ", installDir()],
    ["UninstallString", "REG_SZ", `"${target}" --uninstall`],
    ["EstimatedSize", "REG_DWORD", String(sizeKb)],
    ["NoModify", "REG_DWORD", "1"],
    ["NoRepair", "REG_DWORD", "1"],
  ];
  for (const [name, type, data] of values) await reg(["add", UNINSTALL_KEY, "/v", name, "/t", type, "/d", data, "/f"]);
  return kind;
}

/** Removes the program (not the user's settings), then deletes its folder once this process is gone. */
export async function uninstall(log: Logger) {
  log.info("uninstall");
  await stopOtherInstances();
  await recoverPlacedWindow(dataDir()); // the hub was just killed: nothing else would give it back
  await setAutostart(false);
  await reg(["delete", UNINSTALL_KEY, "/f"]);
  fs.rmSync(shortcutPath(), { force: true });
  // A running exe cannot delete itself: a hidden cmd does it a moment later.
  spawn("cmd.exe", ["/d", "/c", `ping -n 3 127.0.0.1 >nul & rmdir /s /q "${installDir()}"`], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: os.tmpdir(),
  }).unref();
  const kept = path.join(appData(), "RaidtechEdge");
  messageBox(
    tr(
      `${APP_NAME} is uninstalled.\n\nYour settings (apps, Discord…) stay in ${kept}.`,
      `${APP_NAME} est désinstallé.\n\nTes réglages (applications, Discord…) restent dans ${kept}.`,
    ),
  );
}
