import os from "node:os";
import path from "node:path";

/**
 * Where the hub keeps user config, caches and third-party modules.
 * Windows: %APPDATA%\RaidtechEdge   Override with RAIDTECH_EDGE_HOME.
 */
export function dataDir(): string {
  if (process.env.RAIDTECH_EDGE_HOME) return path.resolve(process.env.RAIDTECH_EDGE_HOME);
  const base = process.env.APPDATA ?? path.join(os.homedir(), ".config");
  return path.join(base, "RaidtechEdge");
}
