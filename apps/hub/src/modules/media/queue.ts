import crypto from "node:crypto";
import { MEDIA_ID } from "@raidtech/protocol";

/** A queue or playlist entry as a player gives it, before its cover gets a hub path. */
export interface RawQueueItem {
  id: string;
  title: string;
  artist: string;
  duration: number;
  /** https URL of a small cover. */
  art?: string;
  current?: boolean;
}

/** Hosts the players' small covers come from: the proxy fetches nothing else. */
const THUMB_HOST_RE = /^(?:[a-z0-9-]+\.googleusercontent\.com|i\.ytimg\.com|i\.scdn\.co|mosaic\.scdn\.co|image-cdn-[a-z0-9-]+\.spotifycdn\.com)$/i;

/**
 * Small covers of queue and playlist entries: the widget gets an opaque hub path, the hub fetches the
 * registered URL (players' image hosts only) and keeps the last few in memory.
 */
export class ThumbRegistry {
  private urls = new Map<string, string>();
  private cache = new Map<string, { type: string; body: Buffer }>();
  private fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl;
  }

  register(url: string | undefined): string | undefined {
    if (!url) return undefined;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return undefined;
    }
    if (u.protocol !== "https:" || !THUMB_HOST_RE.test(u.hostname)) return undefined;
    const key = crypto.createHash("sha1").update(url).digest("hex").slice(0, 24);
    if (!this.urls.has(key)) {
      if (this.urls.size >= 1000) this.urls.delete(this.urls.keys().next().value!);
      this.urls.set(key, url);
    }
    return `/m/${MEDIA_ID}/thumbs/${key}`;
  }

  /** The image of a registered key; undefined: unknown key or the host refused. */
  async get(key: string): Promise<{ type: string; body: Buffer } | undefined> {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const url = this.urls.get(key);
    if (!url) return undefined;
    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return undefined;
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > 2_000_000) return undefined;
    if (this.cache.size >= 300) this.cache.delete(this.cache.keys().next().value!);
    const img = { type, body };
    this.cache.set(key, img);
    return img;
  }
}

/** "3:25" or "1:02:03" -> ms. */
export function parseLength(text: string | undefined): number {
  if (!text || !/^\d+(:\d{1,2}){1,2}$/.test(text.trim())) return 0;
  return text
    .trim()
    .split(":")
    .reduce((acc, p) => acc * 60 + Number(p), 0) * 1000;
}

/** The thumbnail closest to `size` pixels wide, at least that big when there is one. */
export function pickImage(list: { url?: string; width?: number | null }[] | undefined, size: number): string | undefined {
  const ok = (list ?? []).filter((x): x is { url: string; width?: number | null } => typeof x?.url === "string");
  if (ok.length === 0) return undefined;
  const sized = ok.filter((x) => typeof x.width === "number");
  if (sized.length === 0) return ok[0]!.url;
  const big = sized.filter((x) => x.width! >= size).sort((a, b) => a.width! - b.width!);
  return (big[0] ?? sized.sort((a, b) => b.width! - a.width!)[0])!.url;
}

type Runs = { runs?: { text?: string }[]; simpleText?: string } | undefined;
const text = (x: Runs) => (x?.runs ? x.runs.map((r) => r.text ?? "").join("") : (x?.simpleText ?? ""));

interface YtmRenderer {
  title?: Runs;
  shortBylineText?: Runs;
  lengthText?: Runs;
  videoId?: string;
  selected?: boolean;
  thumbnail?: { thumbnails?: { url?: string; width?: number }[] };
}

/** YouTube Music's queue (raw renderers from its page, as the API Server plugin returns them). */
export function parseYtmQueue(raw: unknown): RawQueueItem[] {
  const items = (raw as { items?: unknown[] } | null)?.items;
  if (!Array.isArray(items)) return [];
  const out: RawQueueItem[] = [];
  for (const it of items as Record<string, { primaryRenderer?: { playlistPanelVideoRenderer?: YtmRenderer } } & YtmRenderer>[]) {
    const r: YtmRenderer | undefined = it?.playlistPanelVideoRenderer ?? it?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!r || typeof r.videoId !== "string") continue;
    const item: RawQueueItem = { id: r.videoId, title: text(r.title), artist: text(r.shortBylineText), duration: parseLength(text(r.lengthText)) };
    const art = pickImage(r.thumbnail?.thumbnails, 120);
    if (art) item.art = art;
    if (r.selected) item.current = true;
    out.push(item);
  }
  return out;
}

interface SpotifyItem {
  uri?: string;
  name?: string;
  duration_ms?: number;
  artists?: { name?: string }[];
  album?: { images?: { url?: string; width?: number | null }[] };
  /** Podcast episodes. */
  show?: { name?: string };
  images?: { url?: string; width?: number | null }[];
}

function spotifyItem(x: SpotifyItem | null | undefined): RawQueueItem | undefined {
  if (!x || typeof x.uri !== "string" || !x.name) return undefined;
  const item: RawQueueItem = {
    id: x.uri,
    title: x.name,
    artist: x.artists?.map((a) => a.name).filter(Boolean).join(", ") || x.show?.name || "",
    duration: Number(x.duration_ms) || 0,
  };
  const art = pickImage(x.album?.images ?? x.images, 120);
  if (art) item.art = art;
  return item;
}

/** Spotify's GET /me/player/queue: the track playing now, then what comes next. */
export function parseSpotifyQueue(raw: unknown): RawQueueItem[] {
  const q = raw as { currently_playing?: SpotifyItem | null; queue?: SpotifyItem[] } | null;
  const out: RawQueueItem[] = [];
  const now = spotifyItem(q?.currently_playing);
  if (now) out.push({ ...now, current: true });
  for (const x of Array.isArray(q?.queue) ? q!.queue! : []) {
    const item = spotifyItem(x);
    if (item) out.push(item);
  }
  return out;
}

export interface RawPlaylist {
  id: string;
  name: string;
  owner?: string;
  tracks: number;
  art?: string;
}

/** Spotify's GET /me/playlists. */
export function parseSpotifyPlaylists(raw: unknown): RawPlaylist[] {
  const items = (raw as { items?: unknown[] } | null)?.items;
  if (!Array.isArray(items)) return [];
  const out: RawPlaylist[] = [];
  for (const p of items as {
    id?: string;
    name?: string;
    owner?: { display_name?: string };
    tracks?: { total?: number };
    items?: { total?: number };
    images?: { url?: string; width?: number | null }[] | null;
  }[]) {
    if (!p || typeof p.id !== "string" || !/^[A-Za-z0-9]{10,40}$/.test(p.id)) continue;
    const pl: RawPlaylist = { id: p.id, name: p.name || "?", tracks: Number(p.tracks?.total ?? p.items?.total) || 0 };
    if (p.owner?.display_name) pl.owner = p.owner.display_name;
    const art = pickImage(p.images ?? undefined, 120);
    if (art) pl.art = art;
    out.push(pl);
  }
  return out;
}
