// Covers for the games of launchers that keep none on disk (Battle.net, Riot, Ubisoft, GOG, Rockstar): most of them
// are also sold on Steam, whose public store search gives the app id, and Steam's CDN its library art. Only a game
// whose name matches exactly gets art (else letter tiles). Lookups are remembered in artDir\store-lookup.json.
// Games Steam does not sell at all (Star Citizen, Roblox) take fixed art from KNOWN_ART instead.
import fs from "node:fs";
import path from "node:path";
import { cacheArt } from "./epic.ts";
import type { Game } from "./types.ts";

const SEARCH = "https://store.steampowered.com/api/storesearch/";
const CDN = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps";
/** A name Steam does not sell is asked again after a week (it may come to Steam). */
const RETRY_MS = 7 * 24 * 3600_000;
const TIMEOUT_MS = 10_000;

type Lookup = Record<string, { appid: number | null; at: number }>;
type Art = Game["art"];

/**
 * Launchers whose games Steam does not sell (so its search finds nothing): fixed art, picked by hand from
 * SteamGridDB's community uploads (static PNG / JPG only). Every channel of a launcher (Star Citizen LIVE, PTU...)
 * shares it.
 */
const SGDB = "https://cdn2.steamgriddb.com";
export const KNOWN_ART: Partial<Record<Game["source"], Art>> = {
  rsi: {
    cover: `${SGDB}/grid/16170aed36104ea489ad3ab4683a8557.png`,
    hero: `${SGDB}/hero/92a795b46873063e419773b4f310fc29.jpg`,
    logo: `${SGDB}/logo/0b8becede7a3559aa2deeff99c51d9c6.png`,
  },
  roblox: {
    cover: `${SGDB}/grid/15c08959e5e7b1930cb81c503058b4c4.png`,
    hero: `${SGDB}/hero/1e3b2280c3c02e5e9a89259bdf6e887c.png`,
    logo: `${SGDB}/logo/05959582fd11fd858d3280739df2b715.png`,
  },
};

async function addKnownArt(g: Game, urls: Art, artDir: string): Promise<void> {
  const kinds = Object.keys(urls) as (keyof Art)[];
  const files = await Promise.all(kinds.map((k) => cacheArt(urls[k]!, artDir)));
  kinds.forEach((k, i) => {
    if (files[i]) g.art[k] = files[i];
  });
}

/** "Tom Clancy's Ghost Recon® Breakpoint" and "Ghost Recon Breakpoint" are the same game. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[®™©]/g, "")
    .replace(/[’']/g, "")
    .replace(/^tom clancys\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The app id among the store's results whose name is the game's, null for none. */
export function pickApp(name: string, items: unknown): number | null {
  if (!Array.isArray(items)) return null;
  const want = normalizeName(name);
  if (!want) return null;
  for (const it of items.slice(0, 10)) {
    if (!it || typeof it !== "object") continue;
    const { id, name: n } = it as { id?: unknown; name?: unknown };
    if (typeof id === "number" && Number.isInteger(id) && id > 0 && typeof n === "string" && normalizeName(n) === want) return id;
  }
  return null;
}

function readLookup(file: string): Lookup {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Lookup) : {};
  } catch {
    return {};
  }
}

async function search(name: string): Promise<number | null | undefined> {
  try {
    const url = `${SEARCH}?term=${encodeURIComponent(name)}&l=english&cc=US`;
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { items?: unknown };
    return pickApp(name, body.items);
  } catch {
    return undefined; // offline: ask again next scan
  }
}

/** Fills the art of `games` (in place) from Steam's store. Never throws; a failed lookup leaves letter tiles. */
export async function addStoreArt(games: Game[], artDir: string, now = Date.now()): Promise<void> {
  if (games.length === 0) return;
  const file = path.join(artDir, "store-lookup.json");
  const lookup = readLookup(file);
  let dirty = false;
  // One at a time: a handful of games, scanned rarely, and the store is not hammered.
  for (const g of games) {
    const known = KNOWN_ART[g.source];
    if (known) {
      await addKnownArt(g, known, artDir);
      continue;
    }
    const key = normalizeName(g.name);
    if (!key) continue;
    let entry = lookup[key];
    if (!entry || (entry.appid === null && now - entry.at > RETRY_MS)) {
      const appid = await search(g.name);
      if (appid === undefined) continue;
      entry = lookup[key] = { appid, at: now };
      dirty = true;
    }
    if (!entry.appid) continue;
    const base = `${CDN}/${entry.appid}`;
    const [cover, hero, logo, header] = await Promise.all([
      cacheArt(`${base}/library_600x900_2x.jpg`, artDir),
      cacheArt(`${base}/library_hero.jpg`, artDir),
      cacheArt(`${base}/logo.png`, artDir),
      cacheArt(`${base}/header.jpg`, artDir),
    ]);
    if (cover) g.art.cover = cover;
    if (hero) g.art.hero = hero;
    if (logo) g.art.logo = logo;
    if (header) g.art.header = header;
  }
  if (dirty) {
    try {
      fs.mkdirSync(artDir, { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(lookup));
      fs.renameSync(`${file}.tmp`, file);
    } catch {
      // Not remembered: asked again next scan.
    }
  }
}
