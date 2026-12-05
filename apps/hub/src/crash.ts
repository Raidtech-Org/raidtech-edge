import type { Logger } from "./log.ts";

/**
 * What the hub does with an error nothing caught: an exception is written to the log and the
 * worker exits with code 1 (the supervisor starts it again); a rejected promise is written and
 * the hub keeps running.
 */
export function crashHandlers(log: Logger, exit: (code: number) => void) {
  return {
    uncaught(err: unknown) {
      try {
        log.error("uncaught exception:", err);
      } catch {
        /* the exit below matters more */
      }
      exit(1);
    },
    rejection(reason: unknown) {
      try {
        log.error("unhandled rejection:", reason);
      } catch {
        /* never crash because of logging */
      }
    },
  };
}

export function installCrashHandlers(log: Logger) {
  const h = crashHandlers(log, (code) => process.exit(code));
  process.on("uncaughtException", h.uncaught);
  process.on("unhandledRejection", h.rejection);
}

/** Calls `onLine` for every non-empty line of a text stream (chunks may split lines; the last one may lack a newline). */
export function pipeLines(stream: NodeJS.ReadableStream, onLine: (line: string) => void) {
  let rest = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    const parts = (rest + chunk).split(/\r?\n/);
    rest = parts.pop() ?? "";
    for (const line of parts) if (line) onLine(line);
  });
  stream.on("end", () => {
    if (rest) onLine(rest);
    rest = "";
  });
}
