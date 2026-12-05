import fs from "node:fs";
import path from "node:path";
import { inspect } from "node:util";

export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  child(scope: string): Logger;
}

export type Sink = (level: "info" | "warn" | "error", line: string) => void;

const consoleSink: Sink = (level, line) => (level === "info" ? console.log(line) : console.error(line));

/**
 * Also writes to a log file, so the hub stays debuggable when it runs in the
 * background (tray / autostart) without a console. Past `maxBytes` (checked at start and every
 * `checkEvery` lines), the file becomes hub.old.log (replacing the previous one) and a new one starts.
 */
export function fileSink(file: string, maxBytes = 1024 * 1024, checkEvery = 200): Sink {
  const old = path.join(path.dirname(file), "hub.old.log");
  const rotate = () => {
    try {
      if (fs.statSync(file).size <= maxBytes) return;
    } catch {
      return; // no file yet
    }
    try {
      fs.rmSync(old, { force: true });
      fs.renameSync(file, old);
    } catch {
      try {
        fs.truncateSync(file, 0); // locked or blocked: lose the history rather than grow forever
      } catch {
        /* keep writing */
      }
    }
  };
  rotate();
  let writes = 0;
  return (_level, line) => {
    if (++writes % checkEvery === 0) rotate();
    try {
      fs.appendFileSync(file, line + "\n");
    } catch {
      /* disk issue: never crash because of logging */
    }
  };
}

export function createLogger(scope = "hub", sinks: Sink[] = [consoleSink]): Logger {
  const write = (level: "info" | "warn" | "error", args: unknown[]) => {
    const text = args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 3 }))).join(" ");
    const line = `${new Date().toISOString().slice(11, 19)} [${scope}]${level === "info" ? "" : ` ${level.toUpperCase()}`} ${text}`;
    for (const sink of sinks) sink(level, line);
  };
  return {
    info: (...a) => write("info", a),
    warn: (...a) => write("warn", a),
    error: (...a) => write("error", a),
    child: (sub) => createLogger(`${scope}:${sub}`, sinks),
  };
}

export { consoleSink };

/** Logger that swallows everything (tests). */
export const silentLogger: Logger = {
  info() {},
  warn() {},
  error() {},
  child: () => silentLogger,
};
