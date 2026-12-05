import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Game } from "./types.ts";

export interface EpicItem {
  appName: string;
  displayName: string;
  installLocation: string;
  installSize: number;
  namespace: string;
  itemId: string;
}

export type EpicArt = { cover?: string; hero?: string; logo?: string };

const MAX_ART_BYTES = 15 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** A `.item` manifest. Null when invalid, half-installed, or a DLC (MainGameAppName is another app). */
export function parseEpicItem(text: string): EpicItem | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const appName = str(o.AppName);
  const displayName = str(o.DisplayName);
  if (!appName || !displayName) return null;
  if (o.bIsIncompleteInstall === true) return null;
  const main = str(o.MainGameAppName);
  if (main && main !== appName) return null;
  const size = Number(o.InstallSize);
  return {
    appName,
    displayName,
    installLocation: str(o.InstallLocation),
    installSize: Number.isFinite(size) && size > 0 ? size : 0,
    namespace: str(o.CatalogNamespace),
    itemId: str(o.CatalogItemId),
  };
}

export function epicLaunchUri(i: EpicItem): string {
  const part = [i.namespace, i.itemId, i.appName].map(encodeURIComponent).join("%3A");
  return `com.epicgames.launcher://apps/${part}?action=launch&silent=true`;
}

const IMAGE_KINDS: Record<string, keyof EpicArt> = {
  DieselGameBoxTall: "cover",
  DieselGameBox: "hero",
  DieselGameBoxLogo: "logo",
};

/** catcache.bin: base64 of a JSON array of catalog items. Keyed by item id. */
export function parseCatcache(base64: string): Map<string, EpicArt> {
  const out = new Map<string, EpicArt>();
  let items: unknown;
  try {
    items = JSON.parse(Buffer.from(base64.trim(), "base64").toString("utf8"));
  } catch {
    return out;
  }
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const { id, keyImages } = item as { id?: unknown; keyImages?: unknown };
    if (typeof id !== "string" || !Array.isArray(keyImages)) continue;
    const art: EpicArt = {};
    for (const img of keyImages) {
      if (!img || typeof img !== "object") continue;
      const { type, url } = img as { type?: unknown; url?: unknown };
      const kind = typeof type === "string" ? IMAGE_KINDS[type] : undefined;
      if (!kind || typeof url !== "string" || art[kind]) continue;
      try {
        if (new URL(url).protocol !== "https:") continue;
      } catch {
        continue;
      }
      art[kind] = url;
    }
    if (art.cover || art.hero || art.logo) out.set(id, art);
  }
  return out;
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Downloads an image once into artDir as epic-<sha1(url)>.<jpg|png>. Undefined on any failure. */
export async function cacheArt(url: string, artDir: string): Promise<string | undefined> {
  try {
    if (new URL(url).protocol !== "https:") return undefined;
    const base = path.join(artDir, `epic-${createHash("sha1").update(url).digest("hex")}`);
    for (const ext of ["jpg", "png"]) {
      if (isFile(`${base}.${ext}`)) return `${base}.${ext}`;
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return undefined;
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!type.startsWith("image/")) return undefined;
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_ART_BYTES) return undefined;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_ART_BYTES) return undefined;
    const file = `${base}.${type === "image/png" ? "png" : "jpg"}`;
    fs.mkdirSync(artDir, { recursive: true });
    // Through a temp file: a download killed mid-write never leaves a truncated image that counts as cached.
    fs.writeFileSync(`${file}.tmp`, bytes);
    fs.renameSync(`${file}.tmp`, file);
    return file;
  } catch {
    return undefined;
  }
}

export async function readEpic(artDir: string, root: string | undefined = process.env.ProgramData): Promise<Game[]> {
  if (!root) return [];
  const data = path.join(root, "Epic", "EpicGamesLauncher", "Data");
  let files: string[];
  try {
    files = fs.readdirSync(path.join(data, "Manifests")).filter((f) => f.toLowerCase().endsWith(".item"));
  } catch {
    return [];
  }
  const items: EpicItem[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(data, "Manifests", file), "utf8");
    } catch {
      continue;
    }
    const item = parseEpicItem(text);
    if (!item || seen.has(item.appName)) continue;
    seen.add(item.appName);
    items.push(item);
  }
  if (items.length === 0) return [];

  let catalog = new Map<string, EpicArt>();
  try {
    catalog = parseCatcache(fs.readFileSync(path.join(data, "Catalog", "catcache.bin"), "utf8"));
  } catch {
    // No catalog cache: letter tiles on the Edge.
  }

  return Promise.all(
    items.map(async (item) => {
      const game: Game = {
        id: `epic:${item.appName}`,
        source: "epic",
        name: item.displayName,
        sizeOnDisk: item.installSize,
        updatePending: false,
        installDir: item.installLocation,
        launch: epicLaunchUri(item),
        art: {},
      };
      const urls = catalog.get(item.itemId);
      if (urls) {
        const [cover, hero, logo] = await Promise.all([
          urls.cover ? cacheArt(urls.cover, artDir) : undefined,
          urls.hero ? cacheArt(urls.hero, artDir) : undefined,
          urls.logo ? cacheArt(urls.logo, artDir) : undefined,
        ]);
        if (cover) game.art.cover = cover;
        if (hero) {
          game.art.hero = hero;
          game.art.header = hero; // DieselGameBox is Epic's landscape art
        }
        if (logo) game.art.logo = logo;
      }
      return game;
    }),
  );
}
