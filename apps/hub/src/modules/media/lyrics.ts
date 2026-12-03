import type { MediaLyrics } from "@raidtech/protocol";
import { VERSION } from "../../version.ts";
import { toLyrics } from "./convert.ts";

const API = "https://lrclib.net/api";

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface Track {
  title: string;
  artist: string;
  album: string;
  /** ms, 0 if unknown */
  duration: number;
}

export const lyricsKey = (t: Pick<Track, "title" | "artist">) => `${t.artist}|${t.title}`;

/** Video titles often carry extras: "Song (Official Video)", "Song [Lyrics]", "Song - Remastered 2011". */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s*[([](official|lyrics?|audio|video|music video|clip officiel|hd|4k|visualizer)[^)\]]*[)\]]/gi, "")
    .replace(/\s+-\s+(remaster(ed)?|official).*$/i, "")
    .trim();
}

/**
 * Looks the track up on lrclib.net (free, no account). Exact match first (title, artist,
 * album, duration), then a search by title and artist, the closest duration winning.
 */
export async function fetchLyrics(track: Track, fetchImpl: typeof fetch = fetch): Promise<MediaLyrics> {
  const key = lyricsKey(track);
  const headers = { "User-Agent": `RaidtechEdgeHub/${VERSION}` };
  const get = async (url: string) => {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`lrclib: HTTP ${res.status}`);
    return res.json() as Promise<unknown>;
  };
  const title = cleanTitle(track.title) || track.title;
  const seconds = Math.round(track.duration / 1000);

  if (track.artist) {
    const q = new URLSearchParams({ track_name: title, artist_name: track.artist });
    if (track.album) q.set("album_name", track.album);
    if (seconds > 0) q.set("duration", String(seconds));
    const exact = (await get(`${API}/get?${q}`)) as LrclibRecord | undefined;
    if (exact && (exact.syncedLyrics || exact.plainLyrics || exact.instrumental)) return toLyrics(key, exact);
  }

  const q = new URLSearchParams({ track_name: title });
  if (track.artist) q.set("artist_name", track.artist);
  const found = ((await get(`${API}/search?${q}`)) as LrclibRecord[] | undefined) ?? [];
  const usable = found.filter((r) => r && (r.syncedLyrics || r.plainLyrics));
  if (seconds > 0) usable.sort((a, b) => Math.abs((a.duration ?? 0) - seconds) - Math.abs((b.duration ?? 0) - seconds));
  // Prefer a synced version among the closest ones.
  const best = usable.slice(0, 3).find((r) => r.syncedLyrics) ?? usable[0];
  if (best && seconds > 0 && best.duration && Math.abs(best.duration - seconds) > 8) return toLyrics(key, undefined);
  return toLyrics(key, best);
}
