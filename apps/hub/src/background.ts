/**
 * Starts Raidtech Edge Hub in the background (tray icon only, no console window) and exits.
 *   pnpm hub:bg
 *
 * A detached node process gets no console at all on Windows. (conhost --headless, used for
 * the autostart Run key, exits immediately when spawned from node, so it is not used here.)
 */
import { spawn } from "node:child_process";
import path from "node:path";

spawn(process.execPath, [path.join(import.meta.dirname, "main.ts")], {
  detached: true,
  stdio: "ignore",
  windowsHide: true,
}).unref();
// (The executable does not use this: it supervises itself, see exe.ts.)
console.log("Raidtech Edge Hub démarré en arrière-plan (icône dans la barre des tâches).");
