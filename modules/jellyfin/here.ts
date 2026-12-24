// Playing on the Xeneon itself: asks the server for a stream this screen can play (the file as it is, else one the
// server converts), relays it, keeps the queue, and tells the server where the film is so it can be resumed anywhere.
//
// The page gets an address on the hub with a random key, good for this stream only. The server's address and the token
// stay here: they are added to each request, and taken out of the playlists the server writes.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError } from "../../apps/hub/src/module.ts";
import { ApiError, type Api } from "./api.ts";
import { ms, ticks, toNow, type Extras, type Lang, type RawItem, type RawStream } from "./map.ts";
import type { JfCan, JfHere, JfPlayMode } from "./types.ts";

/** No word from the page for this long (it reports every 10 s): it is gone. */
export const LEASE_MS = 45_000;
const MAX_QUEUE = 500;
/** High enough for the file itself: the server is usually on the local network. */
const BITRATE = 120_000_000;
const PLAYABLE = "Movie,Episode,Audio,Video,MusicVideo";

interface RawSource {
  Id?: string;
  SupportsDirectPlay?: boolean;
  TranscodingUrl?: string;
  MediaStreams?: (RawStream & { IsTextSubtitleStream?: boolean })[];
  DefaultAudioStreamIndex?: number;
  DefaultSubtitleStreamIndex?: number;
}
interface Upstream {
  /** "videos" or "audio", with the item. */
  base: string;
  /** Of the first playlist: what the server decided. */
  query: string;
}
interface Playing {
  key: string;
  client: string;
  can: JfCan;
  queue: string[];
  index: number;
  item: RawItem;
  source: RawSource;
  session: string;
  /** Converted whole: this screen could not play what the file holds. */
  convert: boolean;
  /** Undefined: the file as it is. */
  hls?: Upstream;
  audio?: number;
  /** -1: none. */
  sub: number;
  position: number;
  at: number;
  paused: boolean;
  volume?: number;
  muted: boolean;
}

export interface HereDeps {
  signedIn(): { api: Api; userId: string };
  deviceId(): string;
  lang(): Lang;
  now(): number;
  warn(text: string): void;
  push(): void;
  extras(itemId: string): Extras | undefined;
  loadExtras(itemId: string): void;
  nextOf(seriesId: string): Promise<RawItem | undefined>;
}

const CAN: (keyof JfCan)[] = ["mkv", "hevc", "av1", "ac3", "eac3"];
export const readCan = (v: unknown): JfCan => {
  const o = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(CAN.map((k) => [k, o[k] === true])) as unknown as JfCan;
};

/** What this screen plays, in Jellyfin's words. */
export function profile(can: JfCan) {
  const video = ["h264", can.hevc && "hevc", "vp9", can.av1 && "av1"].filter(Boolean).join(",");
  const audio = ["aac", "mp3", "opus", "flac", can.ac3 && "ac3", can.eac3 && "eac3"].filter(Boolean).join(",");
  const cond = (Condition: string, Property: string, Value: string) => ({ Condition, Property, Value, IsRequired: false });
  const plain = [cond("NotEquals", "IsAnamorphic", "true"), cond("NotEquals", "IsInterlaced", "true")];
  return {
    Name: "EdgeFin",
    MaxStreamingBitrate: BITRATE,
    MaxStaticBitrate: BITRATE,
    MusicStreamingTranscodingBitrate: 320_000,
    DirectPlayProfiles: [
      { Type: "Video", Container: "mp4,m4v,mov", VideoCodec: video, AudioCodec: audio },
      { Type: "Video", Container: "webm", VideoCodec: can.av1 ? "vp8,vp9,av1" : "vp8,vp9", AudioCodec: "vorbis,opus" },
      ...(can.mkv ? [{ Type: "Video", Container: "mkv", VideoCodec: video, AudioCodec: `${audio},vorbis` }] : []),
      { Type: "Audio", Container: "mp3", AudioCodec: "mp3" },
      { Type: "Audio", Container: "aac", AudioCodec: "aac" },
      { Type: "Audio", Container: "m4a,m4b,mp4", AudioCodec: "aac" },
      { Type: "Audio", Container: "flac", AudioCodec: "flac" },
      { Type: "Audio", Container: "ogg,oga,opus,webm,webma", AudioCodec: "opus,vorbis" },
      { Type: "Audio", Container: "wav" },
    ],
    TranscodingProfiles: [
      // The first codec is what the server converts to; the others go through untouched.
      { Type: "Video", Container: "mp4", Protocol: "hls", Context: "Streaming", VideoCodec: ["h264", can.hevc && "hevc", can.av1 && "av1"].filter(Boolean).join(","), AudioCodec: "aac,mp3", MaxAudioChannels: "2", MinSegments: 1, BreakOnNonKeyFrames: false },
      { Type: "Audio", Container: "ts", Protocol: "hls", Context: "Streaming", AudioCodec: "aac", MaxAudioChannels: "2", MinSegments: 1, BreakOnNonKeyFrames: false },
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      { Type: "Video", Codec: "h264", Conditions: [...plain, cond("LessThanEqual", "VideoBitDepth", "8")] },
      { Type: "Video", Codec: "hevc,av1", Conditions: [...plain, cond("LessThanEqual", "VideoBitDepth", "10"), cond("EqualsAny", "VideoRangeType", "SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR")] },
      // The page always plays a file's first sound track: another one goes through the server.
      { Type: "VideoAudio", Conditions: [cond("Equals", "IsSecondaryAudio", "false")] },
    ],
    // Text comes beside the picture; subtitles that are pictures are drawn on it by the server.
    SubtitleProfiles: [{ Format: "vtt", Method: "External" }],
  };
}

const HLS_URL = /^\/(videos|audio)\/([0-9a-f-]{32,36})\/(?:master|main|stream)\.m3u8\?(.+)$/i;
const HLS_FILE = /^(?:master|main)\.m3u8$|^hls1\/[\w-]+\/-?\d+\.(?:ts|mp4|m4s|aac)$/;
/** Takes the token out of an address, or of every address of a playlist. */
export const withoutToken = (text: string) => text.replace(/([?&])api_?key=[^&\s"]*(&?)/gi, (_m, a: string, b: string) => (b ? a : ""));

export function createHere(deps: HereDeps) {
  let playing: Playing | undefined;
  /** Each start, change or stop takes a turn: an answer that comes after another began is dropped. */
  let turn = 0;
  let lease: NodeJS.Timeout | undefined;

  const streamOf = (p: Playing, index: number) => p.source.MediaStreams?.find((s) => s.Index === index);
  /** The subtitles shown beside the picture (text), if that is what is chosen. */
  const textSub = (p: Playing) => p.sub >= 0 && !!streamOf(p, p.sub)?.IsTextSubtitleStream;
  const isVideo = (i: RawItem) => i.Type !== "Audio" && i.Type !== "AudioBook";

  function state(): JfHere | undefined {
    const p = playing;
    if (!p) return undefined;
    const now = toNow(
      {
        NowPlayingItem: { ...p.item, MediaStreams: p.source.MediaStreams },
        NowPlayingQueue: p.queue,
        PlayState: {
          PositionTicks: ticks(p.position),
          CanSeek: true,
          IsPaused: p.paused,
          IsMuted: p.muted,
          VolumeLevel: p.volume,
          AudioStreamIndex: p.audio,
          SubtitleStreamIndex: p.sub,
          PlayMethod: p.hls ? "Transcode" : "DirectPlay",
        },
      },
      deps.extras(p.item.Id!),
      p.at,
      deps.lang(),
    )!;
    const root = `/m/jellyfin/play/${p.key}`;
    return {
      client: p.client,
      key: p.key,
      url: `${root}/${p.hls ? "hls/master.m3u8" : "file"}`,
      hls: !!p.hls,
      video: isVideo(p.item),
      subs: textSub(p) ? `${root}/subs/${p.sub}.vtt` : undefined,
      first: p.index === 0,
      last: p.index === p.queue.length - 1,
      now,
    };
  }

  // ---- What the server is told ----

  const place = (p: Playing) => ({ ItemId: p.item.Id, MediaSourceId: p.source.Id, PlaySessionId: p.session, PositionTicks: ticks(p.position) });
  const report = (p: Playing, what: "" | "/Progress") =>
    deps
      .signedIn()
      .api.send("POST", `/Sessions/Playing${what}`, undefined, {
        ...place(p),
        CanSeek: true,
        IsPaused: p.paused,
        IsMuted: p.muted,
        VolumeLevel: p.volume,
        AudioStreamIndex: p.audio,
        SubtitleStreamIndex: p.sub,
        PlayMethod: p.hls ? "Transcode" : "DirectPlay",
      })
      .catch((e: Error) => deps.warn(`progress: ${e.message}`));
  async function close(p: Playing) {
    try {
      const { api } = deps.signedIn();
      await api.send("POST", "/Sessions/Playing/Stopped", undefined, place(p));
      // Else the server goes on converting for nobody.
      if (p.hls) await api.send("DELETE", "/Videos/ActiveEncodings", { deviceId: deps.deviceId(), playSessionId: p.session });
    } catch (e) {
      deps.warn(`stop: ${(e as Error).message}`);
    }
  }
  function renew() {
    clearTimeout(lease);
    lease = setTimeout(() => void stop(), LEASE_MS);
    lease.unref?.();
  }

  // ---- Starting, changing, stopping ----

  interface Wanted {
    client: string;
    can: JfCan;
    queue: string[];
    index: number;
    at: number;
    audio?: number;
    sub?: number;
    /** The same file again (another track). */
    source?: string;
    /** This screen could not play the file as it is. */
    convert?: boolean;
  }
  async function open(w: Wanted) {
    const mine = ++turn;
    const { api, userId } = deps.signedIn();
    const id = w.queue[w.index]!;
    const before = playing;
    if (before) {
      clearTimeout(lease);
      await close(before);
    }
    try {
      const item = await api.get<RawItem>(`/Items/${id}`, { userId });
      const info = await api.send<{ MediaSources?: RawSource[]; PlaySessionId?: string; ErrorCode?: string }>("POST", `/Items/${id}/PlaybackInfo`, { userId }, {
        UserId: userId,
        MaxStreamingBitrate: BITRATE,
        StartTimeTicks: ticks(w.at),
        AudioStreamIndex: w.audio,
        SubtitleStreamIndex: w.sub,
        MediaSourceId: w.source,
        DeviceProfile: profile(w.can),
        EnableDirectPlay: !w.convert,
        EnableDirectStream: !w.convert,
        EnableTranscoding: true,
        AllowVideoStreamCopy: !w.convert,
        AllowAudioStreamCopy: !w.convert,
        AutoOpenLiveStream: true,
      });
      if (mine !== turn) return;
      const source = info?.MediaSources?.find((s) => s.Id === w.source) ?? info?.MediaSources?.[0];
      const m = HLS_URL.exec(source?.TranscodingUrl ?? "");
      const direct = !w.convert && !!source?.SupportsDirectPlay;
      if (!source?.Id || !info.PlaySessionId || (!direct && !m))
        throw new ModuleError(
          info?.ErrorCode === "NotAllowed"
            ? tr("Your Jellyfin account may not play this", "Ton compte Jellyfin n'a pas le droit de lire ceci")
            : tr("The server cannot convert this for the Xeneon", "Le serveur ne sait pas convertir ceci pour le Xeneon"),
        );
      playing = {
        key: randomBytes(16).toString("hex"),
        client: w.client,
        can: w.can,
        queue: w.queue,
        index: w.index,
        item,
        source,
        session: info.PlaySessionId,
        convert: !!w.convert,
        hls: direct ? undefined : { base: `/${m![1]}/${m![2]}`, query: withoutToken(`?${m![3]}`).replace(/^\?/, "") },
        audio: w.audio ?? source.DefaultAudioStreamIndex,
        sub: w.sub ?? source.DefaultSubtitleStreamIndex ?? -1,
        position: w.at,
        at: deps.now(),
        paused: false,
        volume: before?.volume,
        muted: before?.muted ?? false,
      };
      deps.loadExtras(id);
      renew();
      void report(playing, "");
      deps.push();
    } catch (e) {
      if (mine === turn) {
        playing = undefined;
        deps.push();
      }
      throw e;
    }
  }
  const again = (p: Playing, patch: Partial<Wanted>) => open({ client: p.client, can: p.can, queue: p.queue, index: p.index, at: p.position, audio: p.audio, sub: p.sub, source: p.source.Id, convert: p.convert, ...patch });
  const goTo = (p: Playing, index: number) => open({ client: p.client, can: p.can, queue: p.queue, index, at: 0 });

  async function stop() {
    turn++;
    clearTimeout(lease);
    const p = playing;
    playing = undefined;
    if (!p) return;
    deps.push();
    await close(p);
  }

  /** What to play for an item, and where to begin in it: a series goes on with its next episodes, a song with its album. */
  async function queueOf(item: RawItem, mode: JfPlayMode): Promise<{ queue: string[]; index: number; first: RawItem }> {
    const { api, userId } = deps.signedIn();
    const list = async (route: string, query: Record<string, string | number | boolean | undefined>) =>
      ((await api.get<{ Items?: RawItem[] }>(route, { userId, limit: MAX_QUEUE, enableImages: false, ...query })).Items ?? []).filter((i) => i.Id);
    const from = (items: RawItem[], first: RawItem) => {
      const index = items.findIndex((i) => i.Id === first.Id);
      return index < 0 ? { queue: [first.Id!], index: 0, first } : { queue: items.map((i) => i.Id!), index, first };
    };
    const adding = mode === "next" || mode === "last";
    if (item.Type === "Series" && mode !== "shuffle") {
      const next = await deps.nextOf(item.Id!);
      if (!next?.Id) throw new ModuleError(tr("This series has no episode", "Cette série n'a pas d'épisode"));
      return queueOf(next, mode);
    }
    if (item.Type === "Episode" && item.SeriesId && !adding) return from(await list(`/Shows/${item.SeriesId}/Episodes`, { isMissing: false }), item);
    if (item.Type === "Audio" && item.AlbumId && !adding) return from(await list("/Items", { parentId: item.AlbumId, includeItemTypes: "Audio", sortBy: "ParentIndexNumber,IndexNumber,SortName" }), item);
    if (!item.IsFolder && item.Type !== "MusicArtist") return { queue: [item.Id!], index: 0, first: item };
    const items = await list("/Items", {
      ...(item.Type === "MusicArtist" ? { artistIds: item.Id } : { parentId: item.Id }),
      recursive: true,
      includeItemTypes: PLAYABLE,
      sortBy: mode === "shuffle" ? "Random" : item.Type === "MusicAlbum" ? "ParentIndexNumber,IndexNumber,SortName" : undefined,
    });
    if (!items[0]) throw new ModuleError(tr("There is nothing to play in it", "Il n'y a rien à lire dedans"));
    return from(items, items[0]);
  }

  async function play(item: RawItem, mode: JfPlayMode, client: string, can: JfCan) {
    const q = await queueOf(item, mode);
    const p = playing;
    if (p && p.client === client && (mode === "next" || mode === "last")) {
      const queue = [...p.queue];
      queue.splice(mode === "next" ? p.index + 1 : queue.length, 0, ...q.queue);
      playing = { ...p, queue: queue.slice(0, p.index + MAX_QUEUE) };
      return deps.push();
    }
    await open({ client, can, queue: q.queue, index: q.index, at: mode === "resume" ? ms(q.first.UserData?.PlaybackPositionTicks) : 0 });
  }

  /** What the page says and asks about the stream it plays. */
  async function said(m: Record<string, unknown>) {
    const p = playing;
    // About a stream that is over: nothing to do.
    if (!p || m.key !== p.key) return;
    if (typeof m.position === "number" && Number.isFinite(m.position)) p.position = Math.max(0, m.position);
    if (typeof m.volume === "number" && Number.isFinite(m.volume)) p.volume = Math.round(Math.max(0, Math.min(100, m.volume)));
    if (typeof m.paused === "boolean") p.paused = m.paused;
    if (typeof m.muted === "boolean") p.muted = m.muted;
    p.at = deps.now();
    renew();
    switch (m.what) {
      case "progress":
        void report(p, "/Progress");
        return deps.push();
      case "ended":
        // At its very end, so the server marks it watched.
        p.position = ms(p.item.RunTimeTicks) || p.position;
        return p.index + 1 < p.queue.length ? goTo(p, p.index + 1) : stop();
      case "next":
        return p.index + 1 < p.queue.length ? goTo(p, p.index + 1) : undefined;
      case "previous":
        return p.index > 0 ? goTo(p, p.index - 1) : undefined;
      case "stop":
        return stop();
      case "failed":
        if (!p.convert) return again(p, { convert: true });
        await stop();
        throw new ModuleError(tr("The Xeneon could not play this", "Le Xeneon n'a pas réussi à lire ceci"));
      case "audio":
        if (typeof m.value !== "number" || streamOf(p, m.value)?.Type !== "Audio") throw new ModuleError(tr("Invalid request", "Requête invalide"));
        return again(p, { audio: m.value });
      case "subtitles": {
        const sub = m.value;
        if (typeof sub !== "number" || (sub !== -1 && streamOf(p, sub)?.Type !== "Subtitle")) throw new ModuleError(tr("Invalid request", "Requête invalide"));
        // Beside the picture before and after: the stream goes on.
        const drawn = p.sub >= 0 && !textSub(p);
        const beside = sub === -1 || !!streamOf(p, sub)?.IsTextSubtitleStream;
        if (drawn || !beside) return again(p, { sub });
        p.sub = sub;
        void report(p, "/Progress");
        return deps.push();
      }
      default:
        throw new ModuleError(tr("Invalid request", "Requête invalide"));
    }
  }

  // ---- The stream, relayed ----

  const NOT_FOUND = (res: ServerResponse, status = 404) => {
    if (!res.headersSent) res.writeHead(status, { "Content-Type": "text/plain" });
    res.end();
  };
  async function http(subPath: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const m = /^\/play\/([0-9a-f]{32})\/(file|subs\/(\d{1,4})\.vtt|hls\/(.+))$/.exec(subPath);
    if (!m) return false;
    const p = playing;
    if (!p || m[1] !== p.key || req.method !== "GET") return NOT_FOUND(res), true;
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const asked = new URL(req.url ?? "/", "http://localhost").search.slice(1);
    const kind = isVideo(p.item) ? "Videos" : "Audio";
    let route: string;
    let query = "";
    if (m[2] === "file") {
      route = `/${kind}/${p.item.Id}/stream`;
      query = new URLSearchParams({ static: "true", mediaSourceId: p.source.Id!, playSessionId: p.session, deviceId: deps.deviceId() }).toString();
    } else if (m[3]) {
      if (!streamOf(p, Number(m[3]))?.IsTextSubtitleStream) return NOT_FOUND(res), true;
      route = `/Videos/${p.item.Id}/${encodeURIComponent(p.source.Id!)}/Subtitles/${m[3]}/0/Stream.vtt`;
    } else {
      if (!p.hls || !HLS_FILE.test(m[4]!)) return NOT_FOUND(res), true;
      route = `${p.hls.base}/${m[4]}`;
      query = m[4] === "master.m3u8" ? p.hls.query : withoutToken(`?${asked}`).replace(/^\?/, "");
    }
    try {
      const { api } = deps.signedIn();
      const r = await api.stream(`${route}${query ? `?${query}` : ""}`, { range: m[2] === "file" ? req.headers.range : undefined, signal: gone.signal });
      if (route.endsWith(".m3u8")) {
        const text = withoutToken(await r.text());
        res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "no-store" });
        res.end(text);
        return true;
      }
      const type = m[3] ? "text/vtt; charset=utf-8" : (r.headers.get("content-type") ?? "");
      const headers: Record<string, string> = { "Content-Type": /^(video|audio)\/[\w.+-]+$|^text\/vtt/i.test(type) ? type : "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
      // The text may have been unzipped on the way: its length would be wrong.
      if (!m[3]) for (const h of ["content-length", "content-range", "accept-ranges"]) if (r.headers.get(h)) headers[h] = r.headers.get(h)!;
      res.writeHead(r.status, headers);
      if (r.body) await pipeline(Readable.fromWeb(r.body as never), res);
      else res.end();
    } catch (e) {
      // The page left (a seek, another film): nothing to say.
      if (!gone.signal.aborted) deps.warn(`stream: ${(e as Error).message}`);
      if (res.headersSent) res.destroy();
      else NOT_FOUND(res, e instanceof ApiError && e.status ? e.status : 502);
    }
    return true;
  }

  return {
    state,
    play,
    said,
    stop,
    http,
    /** Signed out by the server: nothing more to tell it. */
    drop() {
      turn++;
      clearTimeout(lease);
      playing = undefined;
    },
  };
}
