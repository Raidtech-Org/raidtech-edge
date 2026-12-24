// Jellyfin's objects → what the Edge shows. Pure (tested from apps/hub/test/jellyfin.test.ts).
import type { JfChapter, JfDetail, JfItem, JfKind, JfNow, JfPlayer, JfSegment, JfSegmentKind, JfTrack } from "./types.ts";

export type Lang = "en" | "fr";

/** Jellyfin counts in ticks of 100 ns. */
export const ms = (ticks: number | null | undefined) => (typeof ticks === "number" && ticks > 0 ? Math.round(ticks / 10_000) : 0);
export const ticks = (v: number) => Math.max(0, Math.round(v)) * 10_000;

/** The fields read (all optional: servers and item types differ). */
export interface RawItem {
  Id?: string;
  Type?: string;
  Name?: string;
  SeriesName?: string;
  SeriesId?: string;
  SeriesPrimaryImageTag?: string;
  IndexNumber?: number;
  IndexNumberEnd?: number;
  ParentIndexNumber?: number;
  ProductionYear?: number;
  RunTimeTicks?: number;
  Overview?: string;
  OfficialRating?: string;
  CommunityRating?: number;
  Genres?: string[];
  ChildCount?: number;
  Album?: string;
  AlbumId?: string;
  AlbumPrimaryImageTag?: string;
  AlbumArtist?: string;
  Artists?: string[];
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
  ParentThumbItemId?: string;
  ParentThumbImageTag?: string;
  CollectionType?: string;
  IsFolder?: boolean;
  UserData?: { PlaybackPositionTicks?: number; PlayedPercentage?: number; Played?: boolean; IsFavorite?: boolean; UnplayedItemCount?: number };
  MediaStreams?: RawStream[];
  Chapters?: { StartPositionTicks?: number; Name?: string }[];
}
export interface RawStream {
  Type?: string;
  Index?: number;
  DisplayTitle?: string;
  Language?: string;
  Codec?: string;
}
export interface RawSession {
  Id?: string;
  DeviceId?: string;
  DeviceName?: string;
  Client?: string;
  UserName?: string;
  SupportsRemoteControl?: boolean;
  SupportedCommands?: string[];
  Capabilities?: { SupportedCommands?: string[] };
  NowPlayingItem?: RawItem;
  NowPlayingQueue?: unknown[];
  PlayState?: {
    PositionTicks?: number;
    CanSeek?: boolean;
    IsPaused?: boolean;
    IsMuted?: boolean;
    VolumeLevel?: number;
    AudioStreamIndex?: number;
    SubtitleStreamIndex?: number;
    PlayMethod?: string;
  };
}
export interface RawSegment {
  Type?: string;
  StartTicks?: number;
  EndTicks?: number;
}

const KINDS: Record<string, JfKind> = {
  Movie: "movie",
  Series: "series",
  Season: "season",
  Episode: "episode",
  MusicAlbum: "album",
  MusicArtist: "artist",
  Audio: "song",
  AudioBook: "song",
  Video: "video",
  MusicVideo: "video",
  Trailer: "video",
  BoxSet: "folder",
  Folder: "folder",
  CollectionFolder: "folder",
  UserView: "folder",
  Playlist: "folder",
  TvChannel: "channel",
  LiveTvChannel: "channel",
  Program: "channel",
};
export const kindOf = (i: RawItem): JfKind => KINDS[i.Type ?? ""] ?? (i.IsFolder ? "folder" : "other");
const isMusic = (k: JfKind) => k === "album" || k === "artist" || k === "song";

export type ImageType = "Primary" | "Backdrop" | "Thumb";
const ID = /^[0-9a-f-]{32,36}$/i;
const TAG = /^[\w-]{1,128}$/;

/** A picture's path on the hub (`/m/jellyfin/img/<item>/<type>/<width>?tag=…`): the hub fetches it from the server. */
export function img(id: string | undefined, type: ImageType, width: number, tag: string | undefined): string | undefined {
  return id && tag && ID.test(id) && TAG.test(tag) ? `/m/jellyfin/img/${id}/${type}/${width}?tag=${tag}` : undefined;
}
const ROUTE = /^\/img\/([0-9a-f-]{32,36})\/(Primary|Backdrop|Thumb)\/(\d{2,4})$/i;
/** Widths served: a fixed list, so the server does not resize for every slot size. */
export const WIDTHS = [160, 320, 480, 640, 1280, 1920];
export function readImg(subPath: string): { id: string; type: ImageType; width: number } | undefined {
  const m = ROUTE.exec(subPath);
  const width = Number(m?.[3]);
  return m && WIDTHS.includes(width) ? { id: m[1]!, type: m[2] as ImageType, width } : undefined;
}

/** Upright (or square, music) picture: an episode shows its series'. */
export function posterOf(i: RawItem, width = 320): string | undefined {
  if (i.Type === "Episode" || i.Type === "Season") {
    const series = img(i.SeriesId, "Primary", width, i.SeriesPrimaryImageTag);
    if (i.Type === "Episode" && series) return series;
    return img(i.Id, "Primary", width, i.ImageTags?.Primary) ?? series;
  }
  return img(i.Id, "Primary", width, i.ImageTags?.Primary) ?? img(i.AlbumId, "Primary", width, i.AlbumPrimaryImageTag);
}
export const backdropOf = (i: RawItem, width = 1920) =>
  img(i.Id, "Backdrop", width, i.BackdropImageTags?.[0]) ?? img(i.ParentBackdropItemId, "Backdrop", width, i.ParentBackdropImageTags?.[0]);
/** 16:9 picture: an episode's own still, else a thumb, else the backdrop. */
export function thumbOf(i: RawItem, width = 640): string | undefined {
  const still = i.Type === "Episode" || i.Type === "Video" || i.Type === "MusicVideo" ? img(i.Id, "Primary", width, i.ImageTags?.Primary) : undefined;
  return still ?? img(i.Id, "Thumb", width, i.ImageTags?.Thumb) ?? img(i.ParentThumbItemId, "Thumb", width, i.ParentThumbImageTag) ?? backdropOf(i, width);
}

/** "S2 E4", "S2 E4-5", "Special 3". */
export function episodeCode(i: RawItem, lang: Lang): string | undefined {
  if (i.IndexNumber === undefined || i.IndexNumber === null) return undefined;
  const e = i.IndexNumberEnd && i.IndexNumberEnd > i.IndexNumber ? `${i.IndexNumber}-${i.IndexNumberEnd}` : `${i.IndexNumber}`;
  if (i.ParentIndexNumber === 0) return lang === "fr" ? `Spécial ${e}` : `Special ${e}`;
  return i.ParentIndexNumber ? `S${i.ParentIndexNumber} E${e}` : `E${e}`;
}

const joined = (...parts: (string | number | null | undefined)[]) => parts.filter((p) => p !== undefined && p !== null && p !== "").join(" · ") || undefined;

function subtitleOf(i: RawItem, lang: Lang): string | undefined {
  switch (kindOf(i)) {
    case "episode":
      return joined(i.SeriesName, episodeCode(i, lang));
    case "season":
      return i.SeriesName;
    case "song":
      return joined(i.Artists?.join(", ") || i.AlbumArtist, i.Album);
    case "album":
      return joined(i.AlbumArtist, i.ProductionYear);
    default:
      return i.ProductionYear ? String(i.ProductionYear) : undefined;
  }
}

export function toItem(i: RawItem, lang: Lang): JfItem {
  const kind = kindOf(i);
  const u = i.UserData ?? {};
  const run = i.RunTimeTicks ?? 0;
  const pct = u.PlayedPercentage ?? (run && u.PlaybackPositionTicks ? (u.PlaybackPositionTicks / run) * 100 : 0);
  return {
    id: i.Id ?? "",
    kind,
    title: i.Name || "?",
    subtitle: subtitleOf(i, lang),
    poster: posterOf(i),
    square: isMusic(kind) || undefined,
    thumb: thumbOf(i),
    // A series' percentage counts its episodes: only what can be resumed shows a bar.
    progress: u.PlaybackPositionTicks ? Math.max(0, Math.min(1, pct / 100)) : 0,
    played: !!u.Played,
    favorite: !!u.IsFavorite,
    unplayed: u.UnplayedItemCount || undefined,
  };
}

/** 8 040 000 → "2 h 14", 2 700 000 → "45 min". */
export function runtime(v: number): string {
  const m = Math.max(1, Math.round(v / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

export function toDetail(i: RawItem, lang: Lang): JfDetail {
  const duration = ms(i.RunTimeTicks);
  const rating = i.CommunityRating ? (Math.round(i.CommunityRating * 10) / 10).toFixed(1) : undefined;
  const container = ["series", "season", "folder", "artist"].includes(kindOf(i));
  return {
    ...toItem(i, lang),
    poster: posterOf(i, 480),
    overview: i.Overview?.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "") || undefined,
    facts: [
      // An album's second line has it already.
      i.ProductionYear && kindOf(i) !== "album" ? String(i.ProductionYear) : "",
      duration && !container ? runtime(duration) : "",
      i.OfficialRating ?? "",
      rating ? `★ ${lang === "fr" ? rating.replace(".", ",") : rating}` : "",
    ].filter(Boolean),
    genres: (i.Genres ?? []).slice(0, 4),
    backdrop: backdropOf(i),
    resumeAt: ms(i.UserData?.PlaybackPositionTicks),
    duration,
  };
}

export const toTracks = (streams: RawStream[] | undefined, type: "Audio" | "Subtitle"): JfTrack[] =>
  (streams ?? [])
    .filter((s) => s.Type === type && typeof s.Index === "number")
    .map((s) => ({ index: s.Index!, label: s.DisplayTitle || [s.Language, s.Codec].filter(Boolean).join(" · ") || `#${s.Index}` }));

export const toChapters = (raw: RawItem["Chapters"]): JfChapter[] =>
  (raw ?? []).map((c, n) => ({ title: c.Name || `${n + 1}`, at: ms(c.StartPositionTicks) })).sort((a, b) => a.at - b.at);

const SEGMENTS: Record<string, JfSegmentKind> = { Intro: "intro", Outro: "outro", Recap: "recap", Preview: "preview", Commercial: "commercial" };
export const toSegments = (raw: RawSegment[] | undefined): JfSegment[] =>
  (raw ?? [])
    .map((s) => ({ kind: SEGMENTS[s.Type ?? ""]!, start: ms(s.StartTicks), end: ms(s.EndTicks) }))
    .filter((s) => s.kind && s.end > s.start)
    .sort((a, b) => a.start - b.start);

/** What the server knows of an item beyond its session: read once per item played. */
export interface Extras {
  streams?: RawStream[];
  chapters: JfChapter[];
  segments: JfSegment[];
}

export function toNow(s: RawSession, extras: Extras | undefined, now: number, lang: Lang): JfNow | undefined {
  const i = s.NowPlayingItem;
  if (!i?.Id) return undefined;
  const p = s.PlayState ?? {};
  const kind = kindOf(i);
  // Some players' sessions come without the streams.
  const streams = i.MediaStreams?.length ? i.MediaStreams : extras?.streams;
  return {
    id: i.Id,
    kind,
    title: i.Name || "?",
    subtitle: subtitleOf(i, lang),
    poster: posterOf(i, 480),
    square: isMusic(kind) || undefined,
    backdrop: backdropOf(i),
    duration: ms(i.RunTimeTicks),
    position: ms(p.PositionTicks),
    at: now,
    paused: !!p.IsPaused,
    muted: !!p.IsMuted,
    volume: typeof p.VolumeLevel === "number" ? Math.max(0, Math.min(100, Math.round(p.VolumeLevel))) : undefined,
    canSeek: !!p.CanSeek && !!i.RunTimeTicks,
    audio: toTracks(streams, "Audio"),
    subs: toTracks(streams, "Subtitle"),
    audioIndex: p.AudioStreamIndex ?? undefined,
    subIndex: p.SubtitleStreamIndex ?? undefined,
    chapters: extras?.chapters ?? [],
    segments: extras?.segments ?? [],
    transcoding: p.PlayMethod === "Transcode" || undefined,
    queue: s.NowPlayingQueue?.length ?? 0,
  };
}

/** The apps that can be driven, the ones playing first, then by name. */
export function toPlayers(raw: RawSession[], extras: (itemId: string) => Extras | undefined, ownDevice: string, now: number, lang: Lang): JfPlayer[] {
  return raw
    .filter((s) => s.Id && s.DeviceId && s.DeviceId !== ownDevice && s.SupportsRemoteControl)
    .map((s) => ({
      id: s.Id!,
      deviceId: s.DeviceId!,
      device: s.DeviceName || s.Client || "?",
      client: s.Client || "",
      user: s.UserName || undefined,
      commands: s.SupportedCommands ?? s.Capabilities?.SupportedCommands ?? [],
      now: toNow(s, s.NowPlayingItem?.Id ? extras(s.NowPlayingItem.Id) : undefined, now, lang),
    }))
    .sort((a, b) => Number(!!b.now) - Number(!!a.now) || a.device.localeCompare(b.device));
}

/** Where it is at `t`. */
export const positionAt = (n: Pick<JfNow, "position" | "at" | "paused" | "duration">, t: number) => {
  const p = n.paused ? n.position : n.position + Math.max(0, t - n.at);
  return n.duration ? Math.min(p, n.duration) : p;
};

/**
 * A player tells the server where it is every few seconds, and we ask the server every other second: the position read
 * is late, and stands still between two reports. Keep our own running clock while it agrees with what is read, so the
 * time on screen neither jumps back nor stutters. `reported` is the position read the time before: when it has not
 * moved there is no new report; when it has, the true position is at most `lateMs` further.
 */
export function steady(prev: JfNow | undefined, next: JfNow, reported: number | undefined, lateMs: number): JfNow {
  if (!prev || prev.id !== next.id) return next;
  // Paused and still there: `at` stays when it paused (and the state is the same, so nothing is sent again).
  if (prev.paused && next.paused && Math.abs(prev.position - next.position) < 1500) return { ...next, position: prev.position, at: prev.at };
  if (prev.paused || next.paused) return next;
  const ahead = positionAt(prev, next.at) - next.position;
  const ok = next.position === reported ? ahead >= 0 : ahead >= -1000 && ahead <= lateMs;
  return ok ? { ...next, position: prev.position, at: prev.at } : next;
}
/** The part being played that can be skipped, if any (its last second is not worth a button). */
export const segmentAt = (n: JfNow, position: number): JfSegment | undefined => n.segments.find((s) => position >= s.start && position < s.end - 1000);
