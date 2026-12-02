export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  child(scope: string): Logger;
}

export function createLogger(scope = "hub"): Logger {
  const stamp = () => new Date().toISOString().slice(11, 19);
  return {
    info: (...a) => console.log(stamp(), `[${scope}]`, ...a),
    warn: (...a) => console.warn(stamp(), `[${scope}]`, ...a),
    error: (...a) => console.error(stamp(), `[${scope}]`, ...a),
    child: (sub) => createLogger(`${scope}:${sub}`),
  };
}

/** Logger that swallows everything (tests). */
export const silentLogger: Logger = {
  info() {},
  warn() {},
  error() {},
  child: () => silentLogger,
};
