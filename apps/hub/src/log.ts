import fs from "node:fs";
import { inspect } from "node:util";

export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  child(scope: string): Logger;
}

type Sink = (level: "info" | "warn" | "error", line: string) => void;

const consoleSink: Sink = (level, line) => (level === "info" ? console.log(line) : console.error(line));

/**
 * Also writes to a log file, so the hub stays debuggable when it runs in the
 * background (tray / autostart) without a console. The file restarts empty when it exceeds 1 MB.
 */
export function fileSink(file: string, maxBytes = 1024 * 1024): Sink {
  try {
    if (fs.statSync(file).size > maxBytes) fs.truncateSync(file, 0);
  } catch {
    /* no file yet */
  }
  return (_level, line) => {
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
