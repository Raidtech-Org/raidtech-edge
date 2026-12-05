import { getCI, parseVdf, type Vdf } from "./vdf.ts";

export interface SteamManifest {
  appid: string;
  name: string;
  installdir: string;
  sizeOnDisk: number;
  lastPlayed?: number;
  stateFlags: number;
}

function asObj(v: string | Vdf | undefined): Vdf | undefined {
  return typeof v === "object" ? v : undefined;
}

function asStr(v: string | Vdf | undefined): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** The "path" of every entry of libraryfolders.vdf. */
export function libraryPaths(text: string): string[] {
  try {
    const folders = asObj(getCI(parseVdf(text), "libraryfolders"));
    if (!folders) return [];
    const out: string[] = [];
    for (const entry of Object.values(folders)) {
      const p = typeof entry === "object" ? asStr(getCI(entry, "path")) : undefined;
      if (p) out.push(p);
    }
    return out;
  } catch {
    return [];
  }
}

/** Null on invalid VDF (half-written while Steam updates) or missing appid/name. */
export function parseAppManifest(text: string): SteamManifest | null {
  let state: Vdf | undefined;
  try {
    state = asObj(getCI(parseVdf(text), "appstate"));
  } catch {
    return null;
  }
  if (!state) return null;
  const appid = asStr(getCI(state, "appid"));
  const name = asStr(getCI(state, "name"));
  if (!appid || !name) return null;
  const last = Number(asStr(getCI(state, "LastPlayed")));
  const manifest: SteamManifest = {
    appid,
    name,
    installdir: asStr(getCI(state, "installdir")) ?? "",
    sizeOnDisk: Number(asStr(getCI(state, "SizeOnDisk"))) || 0,
    stateFlags: Number(asStr(getCI(state, "StateFlags"))) || 0,
  };
  if (last > 0) manifest.lastPlayed = last * 1000;
  return manifest;
}

/** Anything but fully installed (4) means an update or install is pending. */
export function updatePending(flags: number): boolean {
  return flags !== 4;
}

/** From localconfig.vdf: playtime in minutes, last played in ms. */
export function parsePlaytimes(text: string): Map<string, { playtimeMin?: number; lastPlayed?: number }> {
  const out = new Map<string, { playtimeMin?: number; lastPlayed?: number }>();
  try {
    const apps = asObj(getCI(parseVdf(text), "UserLocalConfigStore", "Software", "Valve", "Steam", "apps"));
    if (!apps) return out;
    for (const [appid, entry] of Object.entries(apps)) {
      if (typeof entry !== "object") continue;
      const item: { playtimeMin?: number; lastPlayed?: number } = {};
      const play = Number(asStr(getCI(entry, "Playtime")));
      const last = Number(asStr(getCI(entry, "LastPlayed")));
      if (play > 0) item.playtimeMin = play;
      if (last > 0) item.lastPlayed = last * 1000;
      out.set(appid, item);
    }
  } catch {
    // Unreadable file: no playtimes.
  }
  return out;
}

/** From cloud-storage-namespace-1.json: Steam favorite and hidden collections. */
export function parseCollections(text: string): { favorites: Set<string>; hidden: Set<string> } {
  const result = { favorites: new Set<string>(), hidden: new Set<string>() };
  try {
    const entries: unknown = JSON.parse(text);
    if (!Array.isArray(entries)) return result;
    for (const entry of entries) {
      if (!Array.isArray(entry)) continue;
      const key = entry[0];
      const target =
        key === "user-collections.favorite" ? result.favorites : key === "user-collections.hidden" ? result.hidden : null;
      if (!target) continue;
      const value = (entry[1] as { value?: unknown } | undefined)?.value;
      if (typeof value !== "string") continue;
      const parsed = JSON.parse(value) as { added?: unknown; removed?: unknown };
      const removed = new Set(Array.isArray(parsed.removed) ? parsed.removed.map(String) : []);
      for (const id of Array.isArray(parsed.added) ? parsed.added.map(String) : []) {
        if (!removed.has(id)) target.add(id);
      }
    }
  } catch {
    return { favorites: new Set(), hidden: new Set() };
  }
  return result;
}

/** Steamworks Common Redistributables, SteamVR, Lossless Scaling. */
export const TOOL_APPIDS = new Set(["228980", "250820", "993090"]);

export function isTool(appid: string, name: string): boolean {
  return TOOL_APPIDS.has(appid) || /redistributable|steamvr|proton|steam linux runtime/i.test(name);
}

export function steamLaunchUri(appid: string): string {
  return `steam://rungameid/${appid}`;
}

/** Value of `name` in `reg query` output. REG_DWORD (0x...) comes back as a decimal string. */
export function parseRegValue(stdout: string, name: string): string | undefined {
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^\s*(\S+)\s+(REG_\w+)\s*(.*?)\s*$/.exec(line);
    if (!m || (m[1] ?? "").toLowerCase() !== name.toLowerCase()) continue;
    const value = m[3] ?? "";
    if (m[2] === "REG_DWORD") {
      const n = Number(value);
      return Number.isFinite(n) ? String(n) : undefined;
    }
    return value;
  }
  return undefined;
}
