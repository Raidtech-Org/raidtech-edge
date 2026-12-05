/**
 * Entry point of RaidtechEdgeHub.exe (Node single executable, no console window).
 *
 *   RaidtechEdgeHub.exe               run from anywhere else (Downloads…): installs or updates for this
 *                                     user, then starts the installed copy
 *   RaidtechEdgeHub.exe               installed copy: extracts its files and keeps the hub running
 *   RaidtechEdgeHub.exe --uninstall   removes the program (Windows "Apps" settings call this)
 *   RaidtechEdgeHub.exe --portable    runs where it is, without installing
 *   RaidtechEdgeHub.exe --worker      the hub itself (started by the supervisor)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { runHub } from "./app.ts";
import { installCrashHandlers } from "./crash.ts";
import { loadLang, tr } from "./i18n.ts";
import { install, installedExe, isInstalledCopy, messageBox, uninstall } from "./install.ts";
import { createLogger, fileSink } from "./log.ts";
import { dataDir } from "./paths.ts";
import { extractResources } from "./runtime.ts";
import { supervise } from "./supervisor.ts";

const args = process.argv.slice(1).filter((a) => a.startsWith("--"));
const installedFlag = args.find((a) => a.startsWith("--installed="))?.split("=")[1] as "install" | "update" | undefined;

function logger(scope: string) {
  fs.mkdirSync(dataDir(), { recursive: true });
  return createLogger(scope, [fileSink(path.join(dataDir(), "hub.log"))]);
}

async function main() {
  if (args.includes("--worker")) {
    installCrashHandlers(logger("hub"));
    return runHub({ installed: installedFlag });
  }

  const log = logger("setup");
  loadLang(dataDir()); // language of the message boxes below
  if (args.includes("--uninstall")) return uninstall(log);

  if (!isInstalledCopy() && !args.includes("--portable")) {
    const kind = await install(log);
    spawn(installedExe(), [`--installed=${kind}`], { detached: true, stdio: "ignore" }).unref();
    return;
  }

  const written = extractResources();
  if (written) log.info(`extracted ${written} file(s) to resources`);
  supervise(installedFlag ? [`--installed=${installedFlag}`] : [], logger("supervisor"));
}

main().catch((err) => {
  try {
    logger("setup").error(err);
  } catch {
    /* nothing more we can do */
  }
  messageBox(
    tr("Raidtech Edge Hub could not start:", "Raidtech Edge Hub n'a pas pu démarrer :") + `\n${(err as Error).message ?? err}`,
    undefined,
    true,
  );
  setTimeout(() => process.exit(1), 500);
});
