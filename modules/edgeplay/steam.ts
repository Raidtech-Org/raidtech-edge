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

type ArtKind = "cover" | "hero" | "logo" | "header";

/** Accepted names per kind, best first. Localized games use suffixed names (library_capsule_french.jpg). */
const ART_NAMES: Record<ArtKind, { exact: string[]; suffixed: RegExp }> = {
  cover: { exact: ["library_600x900.jpg", "library_capsule.jpg"], suffixed: /^library_capsule_.+\.jpg$/i },
  hero: { exact: ["library_hero.jpg"], suffixed: /^library_hero_(?!blur).+\.jpg$/i },
  logo: { exact: ["logo.png"], suffixed: /^logo_.+\.png$/i },
  header: { exact: ["library_header.jpg"], suffixed: /^library_header_.+\.jpg$/i },
};

interface ArtFiles {
  cache: string;
  appid: string;
  files: { dir: string; name: string }[];
}

/** Lists the per-app folder and its hash subfolders once. */
function listArt(steamPath: string, appid: string): ArtFiles {
  const cache = path.join(steamPath, "appcache", "librarycache");
  const root = path.join(cache, appid);
  const files: { dir: string; name: string }[] = [];
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (entry.isFile()) {
        files.push({ dir: root, name: entry.name });
      } else if (entry.isDirectory()) {
        const dir = path.join(root, entry.name);
        try {
          for (const sub of fs.readdirSync(dir, { withFileTypes: true })) {
            if (sub.isFile()) files.push({ dir, name: sub.name });
          }
        } catch {
          // Unreadable subfolder.
        }
      }
    }
  } catch {
    // No per-app folder.
  }
  return { cache, appid, files };
}

function pickArt(listing: ArtFiles, kind: ArtKind): string | undefined {
  const { exact, suffixed } = ART_NAMES[kind];
  for (const name of exact) {
    const hit = listing.files.find((f) => f.name.toLowerCase() === name);
    if (hit) return path.join(hit.dir, hit.name);
  }
  const hit = listing.files.find((f) => suffixed.test(f.name));
  if (hit) return path.join(hit.dir, hit.name);
  for (const name of exact) {
    const flat = path.join(listing.cache, `${listing.appid}_${name}`);
    if (isFile(flat)) return flat;
  }
  return undefined;
}

/** appcache\librarycache\<appid>\ (and its hash subfolders), then the old flat <appid>_<file>. */
export function findSteamArt(steamPath: string, appid: string, kind: ArtKind): string | undefined {
  return pickArt(listArt(steamPath, appid), kind);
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
      const common = path.join(apps, "common");
      const installDir = path.join(common, manifest.installdir);
      // No install folder ("" or "."): it would be common\ itself and match every game of this library.
      const inside = path.relative(common, installDir);
      if (!inside || inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) continue;
      seenIds.add(manifest.appid);
      const played = playtimes.get(manifest.appid);
      const game: Game = {
        id: `steam:${manifest.appid}`,
        source: "steam",
        name: manifest.name,
        sizeOnDisk: manifest.sizeOnDisk,
        updatePending: updatePending(manifest.stateFlags),
        installDir,
        launch: steamLaunchUri(manifest.appid),
        art: {},
        steamFavorite: collections.favorites.has(manifest.appid),
        steamHidden: collections.hidden.has(manifest.appid),
      };
      const lastPlayed = Math.max(manifest.lastPlayed ?? 0, played?.lastPlayed ?? 0);
      if (lastPlayed > 0) game.lastPlayed = lastPlayed;
      if (played?.playtimeMin !== undefined) game.playtimeMin = played.playtimeMin;
      const art = listArt(steamPath, manifest.appid);
      const cover = pickArt(art, "cover");
      const hero = pickArt(art, "hero");
      const logo = pickArt(art, "logo");
      if (cover) game.art.cover = cover;
      if (hero) game.art.hero = hero;
      if (logo) game.art.logo = logo;
      const header = pickArt(art, "header");
      if (header) game.art.header = header;
      if (isTool(manifest.appid, manifest.name)) game.tool = true;
      games.push(game);
    }
  }
  return games;
}

/**
 * `reg query <key> /v <name>` value, or null when the key or value is missing (reg.exe exits with 1). Any other
 * failure (timeout, reg.exe not started) is null too, unless `strict`: then it rejects.
 */
function regQuery(key: string, name: string, strict = false): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile("reg.exe", ["query", key, "/v", name], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return strict && err.code !== 1 ? reject(err) : resolve(null);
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

/** The appid Steam says is running, null for none. Rejects when the registry could not be read (we do not know). */
export async function steamRunningAppId(): Promise<string | null> {
  const id = await regQuery("HKCU\\Software\\Valve\\Steam", "RunningAppID", true);
  return id && id !== "0" ? id : null;
}
