import { spawn } from "node:child_process";
import { EXIT_ALREADY_RUNNING } from "./app.ts";
import { pipeLines } from "./crash.ts";
import { tr } from "./i18n.ts";
import { messageBox } from "./install.ts";
import type { Logger } from "./log.ts";

/** A run longer than this resets the restart delay. */
const STABLE_MS = 60_000;
const MIN_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/**
 * Keeps the hub running: starts `<exe> --worker` and starts it again if it crashes
 * (1 s, then up to 30 s between attempts while it keeps crashing).
 * Stops when the hub exits normally (Quit in the tray) or another hub already runs.
 */
export function supervise(firstArgs: string[], log: Logger) {
  let delay = MIN_DELAY_MS / 2; // doubled on the first crash: 1 s
  let args = firstArgs;
  let stopping = false;
  let child: ReturnType<typeof spawn> | undefined;

  const start = () => {
    const startedAt = Date.now();
    child = spawn(process.execPath, ["--worker", ...args], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    args = []; // one-shot flags (e.g. --installed) only on the first start
    // What the worker writes to stderr (a native crash, Node's own messages) goes to hub.log.
    if (child.stderr) pipeLines(child.stderr, (line) => log.warn("worker:", line));
    child.on("error", (err) => log.error("cannot start the hub:", err));
    child.on("exit", (code, signal) => {
      child = undefined;
      if (stopping) return;
      if (code === 0) {
        log.info("hub stopped");
        process.exit(0);
      }
      if (code === EXIT_ALREADY_RUNNING) {
        messageBox(
          tr(
            "Raidtech Edge Hub is already running (icon in the notification area).",
            "Raidtech Edge Hub est déjà lancé (icône dans la zone de notification).",
          ),
        );
        process.exit(0);
      }
      delay = Date.now() - startedAt > STABLE_MS ? MIN_DELAY_MS : Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_MS, delay * 2));
      log.error(`hub crashed (${signal ?? `code ${code}`}), restarting in ${Math.round(delay / 1000)} s`);
      setTimeout(start, delay);
    });
  };

  const stop = () => {
    stopping = true;
    child?.kill();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  start();
}
