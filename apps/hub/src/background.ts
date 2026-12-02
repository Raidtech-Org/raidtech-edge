/**
 * Starts Raidtech Edge Hub in the background (tray icon only, no console window) and exits.
 *   pnpm hub:bg
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { backgroundCommand } from "./autostart.ts";

const { file, args } = backgroundCommand(path.join(import.meta.dirname, "main.ts"));
spawn(file, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
console.log("Raidtech Edge Hub démarré en arrière-plan (icône dans la barre des tâches).");
