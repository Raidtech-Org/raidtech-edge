import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { simplify } from "./convert.ts";
import { cleanTitle } from "./lyrics.ts";

/** Biggest image we accept. */
const MAX_BYTES = 8 * 1024 * 1024;
const CACHE = 300;

export interface Art {
  file: string;
  color?: string;
}

export interface TrackInfo {
  title: string;
  artist: string;
  album: string;
  /** ms, 0 if unknown */
  duration: number;
}

interface DeezerTrack {
  title?: string;
  duration?: number;
  artist?: { name?: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string };
}

/** Album cover (1000×1000) of the track on Deezer's public search, when it surely is the same track. */
export async function deezerCover(track: TrackInfo, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  if (!track.title || !track.artist) return undefined;
  const title = cleanTitle(track.title) || track.title;
  const artist = track.artist.split(/,|&| feat\.? | ft\.? /i)[0]!.trim();
  const q = `artist:"${artist.replace(/"/g, "")}" track:"${title.replace(/"/g, "")}"`;
  const res = await fetchImpl(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: "10" })}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`deezer: HTTP ${res.status}`);
  const data = ((await res.json()) as { data?: DeezerTrack[] }).data ?? [];
  const want = { artist: simplify(artist), title: simplify(title), album: simplify(track.album) };
  const seconds = track.duration / 1000;
  const score = (t: DeezerTrack) => {
    const a = simplify(t.artist?.name ?? "");
    const ti = simplify(t.title ?? "");
    if (!a || !(a.includes(want.artist) || want.artist.includes(a))) return -1;
    if (!ti || !(ti.includes(want.title) || want.title.includes(ti))) return -1;
    let s = 1;
    if (want.album && simplify(t.album?.title ?? "") === want.album) s += 2;
    if (seconds > 0 && t.duration) {
      const d = Math.abs(t.duration - seconds);
      if (d > 10) return -1;
      s += d <= 3 ? 1 : 0;
    }
    return s;
  };
  const best = data.map((t) => ({ t, s: score(t) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s)[0]?.t;
  return best?.album?.cover_xl ?? best?.album?.cover_big;
}

/** Saves a downloaded image as <sha1>.png|jpg. Only real PNG / JPEG, from https. */
export async function downloadArt(url: string, dir: string, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  if (!/^https:\/\//i.test(url)) return undefined;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return undefined;
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) return undefined;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES || buf.length < 100) return undefined;
  const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!png && !jpg) return undefined;
  const file = `${crypto.createHash("sha1").update(buf).digest("hex")}.${png ? "png" : "jpg"}`;
  await fsp.writeFile(path.join(dir, file), buf);
  return file;
}

/**
 * High-definition artwork per track, found once: the player's own image if it gives one,
 * else the album cover on Deezer. null = none found (Windows' small thumbnail stays).
 */
export class ArtResolver {
  private found = new Map<string, Art | null>();
  private jobs = new Map<string, Promise<void>>();
  private retry = new Set<string>();
  private dir: string;
  private fetchImpl: typeof fetch;
  private colorOf: (file: string) => Promise<string | undefined>;
  private onFound: () => void;

  constructor(opts: { dir: string; fetch?: typeof fetch; colorOf(file: string): Promise<string | undefined>; onFound(): void }) {
    this.dir = opts.dir;
    this.fetchImpl = opts.fetch ?? fetch;
    this.colorOf = opts.colorOf;
    this.onFound = opts.onFound;
  }

  /** The art found for this track (undefined: still looking or never asked). */
  get(key: string): Art | null | undefined {
    return this.found.get(key);
  }

  /** Forget a result (the player's own image became available). */
  forget(key: string) {
    if (this.found.get(key) === null) this.found.delete(key);
    if (this.jobs.has(key)) this.retry.add(key);
  }

  /** Looks for the track's art once; `sources` gives URLs to try in order. */
  lookup(key: string, sources: () => Promise<(string | undefined)[]>) {
    if (this.found.has(key) || this.jobs.has(key)) return;
    const job = (async () => {
      let art: Art | null = null;
      try {
        for (const url of await sources()) {
          if (!url) continue;
          const file = await downloadArt(url, this.dir, this.fetchImpl).catch(() => undefined);
          if (!file) continue;
          const color = await this.colorOf(file).catch(() => undefined);
          art = color ? { file, color } : { file };
          break;
        }
      } catch {
        /* offline: keep the small thumbnail */
      }
      // Forgotten while looking: a miss is not kept, so the next lookup tries again.
      if (art || !this.retry.has(key)) this.found.set(key, art);
      this.retry.delete(key);
      if (this.found.size > CACHE) this.found.delete(this.found.keys().next().value!);
      if (art) this.onFound();
    })().finally(() => this.jobs.delete(key));
    this.jobs.set(key, job);
  }

  /** For tests. */
  idle() {
    return Promise.all(this.jobs.values());
  }
}
