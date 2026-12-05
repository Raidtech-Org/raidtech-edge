import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  isTool,
  libraryPaths,
  parseAppManifest,
  parseCollections,
  parsePlaytimes,
  parseRegValue,
  steamLaunchUri,
  updatePending,
} from "./steam-parse.ts";
import type { Game } from "./types.ts";

export interface SteamPaths {
  steamPath: string;
  userId?: string;
}

type ArtFile = "library_600x900.jpg" | "library_hero.jpg" | "logo.png";

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function readText(p: string): string | undefined {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return undefined;
  }
}

/** appcache\librarycache\<appid>\ (and its hash subfolders), then the old flat <appid>_<file>. */
export function findSteamArt(steamPath: string, appid: string, file: ArtFile): string | undefined {
  const cache = path.join(steamPath, "appcache", "librarycache");
  const dir = path.join(cache, appid);
  const direct = path.join(dir, file);
  if (isFile(direct)) return direct;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const nested = path.join(dir, entry.name, file);
      if (isFile(nested)) return nested;
    }
  } catch {
    // No per-app folder.
  }
  const flat = path.join(cache, `${appid}_${file}`);
  return isFile(flat) ? flat : undefined;
}

function libraries(steamPath: string): string[] {
  const text = readText(path.join(steamPath, "steamapps", "libraryfolders.vdf"));
  const listed = text ? libraryPaths(text) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of [steamPath, ...listed]) {
    const key = path.normalize(p).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

export async function readSteam(paths: SteamPaths | null): Promise<Game[]> {
  if (!paths) return [];
  const { steamPath, userId } = paths;

  const config = userId ? path.join(steamPath, "userdata", userId, "config") : undefined;
  const localText = config ? readText(path.join(config, "localconfig.vdf")) : undefined;
  const playtimes = localText ? parsePlaytimes(localText) : new Map<string, { playtimeMin?: number; lastPlayed?: number }>();
  const collText = config ? readText(path.join(config, "cloudstorage", "cloud-storage-namespace-1.json")) : undefined;
  const collections = collText ? parseCollections(collText) : { favorites: new Set<string>(), hidden: new Set<string>() };

  const games: Game[] = [];
  const seenIds = new Set<string>();
  for (const library of libraries(steamPath)) {
    const apps = path.join(library, "steamapps");
    let files: string[];
    try {
      files = fs.readdirSync(apps).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue; // Missing library (unplugged drive).
    }
    for (const file of files) {
      const text = readText(path.join(apps, file));
      const manifest = text ? parseAppManifest(text) : null;
      if (!manifest || seenIds.has(manifest.appid)) continue;
      seenIds.add(manifest.appid);
      const played = playtimes.get(manifest.appid);
      const game: Game = {
        id: `steam:${manifest.appid}`,
        source: "steam",
        name: manifest.name,
        sizeOnDisk: manifest.sizeOnDisk,
        updatePending: updatePending(manifest.stateFlags),
        installDir: path.join(apps, "common", manifest.installdir),
        launch: steamLaunchUri(manifest.appid),
        art: {},
        steamFavorite: collections.favorites.has(manifest.appid),
        steamHidden: collections.hidden.has(manifest.appid),
      };
      const lastPlayed = Math.max(manifest.lastPlayed ?? 0, played?.lastPlayed ?? 0);
      if (lastPlayed > 0) game.lastPlayed = lastPlayed;
      if (played?.playtimeMin !== undefined) game.playtimeMin = played.playtimeMin;
      const cover = findSteamArt(steamPath, manifest.appid, "library_600x900.jpg");
      const hero = findSteamArt(steamPath, manifest.appid, "library_hero.jpg");
      const logo = findSteamArt(steamPath, manifest.appid, "logo.png");
      if (cover) game.art.cover = cover;
      if (hero) game.art.hero = hero;
      if (logo) game.art.logo = logo;
      if (isTool(manifest.appid, manifest.name)) game.tool = true;
      games.push(game);
    }
  }
  return games;
}

/** `reg query <key> /v <name>` value, or null when the key or value is missing. */
function regQuery(key: string, name: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("reg.exe", ["query", key, "/v", name], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(parseRegValue(String(stdout), name) ?? null);
    });
  });
}

function newestUser(steamPath: string): string | undefined {
  let best: { id: string; mtime: number } | undefined;
  try {
    for (const entry of fs.readdirSync(path.join(steamPath, "userdata"), { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "0") continue;
      try {
        const mtime = fs.statSync(path.join(steamPath, "userdata", entry.name, "config", "localconfig.vdf")).mtimeMs;
        if (!best || mtime > best.mtime) best = { id: entry.name, mtime };
      } catch {
        // No localconfig for this user.
      }
    }
  } catch {
    // No userdata folder.
  }
  return best?.id;
}

export async function steamPaths(): Promise<SteamPaths | null> {
  const raw = await regQuery("HKCU\\Software\\Valve\\Steam", "SteamPath");
  if (!raw) return null;
  const steamPath = path.normalize(raw);
  try {
    if (!fs.statSync(steamPath).isDirectory()) return null;
  } catch {
    return null;
  }
  const active = await regQuery("HKCU\\Software\\Valve\\Steam\\ActiveProcess", "ActiveUser");
  const userId = active && active !== "0" ? active : newestUser(steamPath);
  return userId ? { steamPath, userId } : { steamPath };
}

export async function steamRunningAppId(): Promise<string | null> {
  const id = await regQuery("HKCU\\Software\\Valve\\Steam", "RunningAppID");
  return id && id !== "0" ? id : null;
}
