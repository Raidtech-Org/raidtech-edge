import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  MEDIA_ID,
  type MediaAppVolumePayload,
  type MediaAudioState,
  type MediaConnectPayload,
  type MediaControlAction,
  type MediaControlPayload,
  type MediaLyrics,
  type MediaLyricsPayload,
  type MediaPlaylistPlayPayload,
  type MediaPlaylists,
  type MediaQueue,
  type MediaQueuePayload,
  type MediaRepeat,
  type MediaSelectPayload,
  type MediaSession,
  type MediaSettings,
  type MediaSettingsState,
  type MediaState,
  type MediaVolumePayload,
} from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { extractIcons, iconKey } from "../launcher/icons.ts";
import { ArtResolver, deezerCover } from "./artwork.ts";
import { simplify, toAudio, toState, type RawAudio, type RawState } from "./convert.ts";
import { MediaHelper, type MediaBackend } from "./helper.ts";
import { cleanTitle, fetchLyrics, lyricsKey } from "./lyrics.ts";
import { ThumbRegistry, type RawPlaylist, type RawQueueItem } from "./queue.ts";
import { isSpotify, SpotifyClient, SpotifyError } from "./spotify.ts";
import { isYtm, YtmClient } from "./ytm.ts";

const STATE_MS = 1000;
const AUDIO_MS = 2000;
/** How often the linked player's own state (volume) is read: YouTube Music is local, Spotify is online. */
const YTM_MS = 1000;
const SPOTIFY_MS = 3000;
/** Artwork files kept on disk (the newest). */
const ART_KEEP = 300;
const LYRICS_CACHE = 100;

const ART_ROUTE_RE = /^\/art\/([a-f0-9]{40}\.(png|jpg))$/;
const ICON_ROUTE_RE = /^\/icons\/([a-f0-9]{40})\.png$/;
const THUMB_ROUTE_RE = /^\/thumbs\/([a-f0-9]{24})$/;
const ACTIONS: MediaControlAction[] = ["toggle", "play", "pause", "next", "previous", "seek", "shuffle", "repeat"];
const REPEATS: MediaRepeat[] = ["none", "track", "list"];

export interface MediaModuleOptions {
  /** Replaces media.ps1 (tests). */
  backend?: (artDir: string, ctx: ModuleContext) => MediaBackend;
  fetch?: typeof fetch;
  /** Replaces the icon extractor (tests). */
  extract?: typeof extractIcons;
  /** YouTube Music's config file (tests). */
  ytmConfig?: string;
  /** Opens a URL in the PC's browser (Spotify sign-in). */
  openUrl?: (url: string) => void;
}

/** Opens a web page in the PC's default browser. */
function openInBrowser(url: string) {
  spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore" }).unref();
}

const trackKey = (s: Pick<MediaSession, "id" | "title" | "artist" | "album">) => `${s.id}|${s.title}|${s.artist}|${s.album}`;
/** Same song, loosely (players clean titles differently). */
const sameTitle = (a: string | undefined, b: string) => {
  const x = simplify(cleanTitle(a ?? ""));
  const y = simplify(cleanTitle(b));
  return !!x && !!y && (x.includes(y) || y.includes(x));
};

export function createMediaModule(opts: MediaModuleOptions = {}): HubModule {
  let ctx: ModuleContext;
  let backend: MediaBackend;
  let artDir = "";
  let iconDir = "";
  let stateTimer: NodeJS.Timeout | undefined;
  let audioTimer: NodeJS.Timeout | undefined;
  let rawState: RawState = {};
  let rawAudio: RawAudio = {};
  let state: MediaState = { sessions: [], current: null, pinned: false };
  let audio: MediaAudioState = { volume: 0, mute: false, apps: [] };
  let sentState = "";
  let sentAudio = "";
  let pinned: string | null = null;
  let lastError = "";
  const lyrics = new Map<string, MediaLyrics>();
  const lyricsJobs = new Map<string, Promise<MediaLyrics>>();
  let ytm: YtmClient;
  let spotify: SpotifyClient;
  let art: ArtResolver;
  let linkTimer: NodeJS.Timeout | undefined;
  let linkBusy = false;
  let lastSpotify = 0;
  let thumbs: ThumbRegistry;
  /** The queue / playlists last sent to the Edge: "queue-play" and "playlist-play" must name one of them. */
  let lastQueue: { session: string; items: RawQueueItem[] } | undefined;
  let lastPlaylists: RawPlaylist[] = [];

  // ---- app icons (same extractor as the launcher) ----
  /** icon source -> hub URL, or null while extracting / when it failed. */
  const icons = new Map<string, string | null>();
  const iconQueue = new Set<string>();
  let iconJob: Promise<void> | undefined;

  function iconUrl(src: string): string | undefined {
    const known = icons.get(src);
    if (known !== undefined) return known ?? undefined;
    icons.set(src, null);
    iconQueue.add(src);
    iconJob ??= extractQueued().finally(() => (iconJob = undefined));
    return undefined;
  }

  async function extractQueued() {
    while (iconQueue.size) {
      const sources = [...iconQueue];
      iconQueue.clear();
      const keys = await Promise.all(sources.map((s) => iconKey(s)));
      const jobs = sources.flatMap((src, i) => {
        const key = keys[i];
        return key && !fs.existsSync(path.join(iconDir, `${key}.png`)) ? [{ src, out: path.join(iconDir, `${key}.png`) }] : [];
      });
      if (jobs.length) {
        try {
          (await (opts.extract ?? extractIcons)(iconDir, jobs)).forEach((f) => ctx.log.warn(f));
        } catch (err) {
          ctx.log.warn(`icon extraction failed: ${(err as Error).message}`);
        }
      }
      sources.forEach((src, i) => {
        const key = keys[i];
        icons.set(src, key && fs.existsSync(path.join(iconDir, `${key}.png`)) ? `/m/${MEDIA_ID}/icons/${key}.png` : null);
      });
    }
    // The icons are there now: send the states again with them.
    publishState();
    publishAudio();
  }

  // ---- state ----
  function convertState(): MediaState {
    const s = toState(rawState, pinned, { iconUrl, artBase: `/m/${MEDIA_ID}/art/`, audioApps: rawAudio.apps ?? [], now: Date.now() });
    s.sessions = s.sessions.map(decorate);
    return s;
  }

  /** Adds what the player itself gives (its volume, link status) and the high-definition artwork. */
  function decorate(s: MediaSession): MediaSession {
    const out = { ...s };
    const client = isYtm(s.id) ? ytm : isSpotify(s.id) ? spotify : undefined;
    if (client) {
      out.link = client.link;
      const v = client.volume;
      if (v && client.link.status === "ready") out.appVolume = { ...v };
    }
    const hd = s.title ? art.get(trackKey(s)) : undefined;
    if (hd) {
      out.art = `/m/${MEDIA_ID}/art/${hd.file}`;
      if (hd.color) out.color = hd.color;
    }
    return out;
  }

  /** Looks for the current track's high-definition artwork (once per track). */
  function lookupArt() {
    const s = state.sessions.find((x) => x.id === state.current);
    if (!s?.title) return;
    const key = trackKey(s);
    const track = { title: s.title, artist: s.artist, album: s.album, duration: s.duration };
    art.lookup(key, async () => {
      const own: (string | undefined)[] = [];
      if (isYtm(s.id)) {
        const song = await ytm.song();
        if (song && sameTitle(song.title, s.title)) own.push(song.imageSrc ?? undefined);
      } else if (isSpotify(s.id) && spotify.player?.image && sameTitle(spotify.player.title, s.title)) {
        own.push(spotify.player.image);
      }
      if (own.some(Boolean)) return own;
      return [await deezerCover(track, opts.fetch).catch(() => undefined)];
    });
  }

  /** Reads the linked player (YouTube Music, Spotify) of the current session. */
  async function refreshLink() {
    const s = state.sessions.find((x) => x.id === state.current);
    if (!s || linkBusy) return;
    linkBusy = true;
    const client = isYtm(s.id) ? ytm : spotify;
    const wasReady = client.link.status === "ready";
    try {
      if (isYtm(s.id)) await ytm.refresh();
      else if (isSpotify(s.id) && Date.now() - lastSpotify >= SPOTIFY_MS - 100) {
        lastSpotify = Date.now();
        await spotify.refresh();
      } else return;
    } catch (err) {
      failed("player link", err);
    } finally {
      linkBusy = false;
    }
    // Just linked: the player's own image may now replace a web search that found nothing.
    if (!wasReady && client.link.status === "ready" && s.title) {
      art.forget(trackKey(s));
      lookupArt();
    }
    publishState();
  }

  function publishState() {
    state = convertState();
    // positionAt of a session that never timestamps its position moves with the clock: not a change.
    const text = JSON.stringify(state, (k, v) => (k === "positionAt" ? undefined : v));
    if (text === sentState) return;
    sentState = text;
    if (ctx.clientCount() > 0) ctx.broadcast("state", state);
  }

  function publishAudio() {
    audio = toAudio(rawAudio, tr("System sounds", "Sons système"), iconUrl);
    const text = JSON.stringify(audio);
    if (text === sentAudio) return;
    sentAudio = text;
    if (ctx.clientCount() > 0) ctx.broadcast("audio", audio);
  }

  function failed(what: string, err: unknown) {
    const msg = `${what}: ${(err as Error).message}`;
    if (msg !== lastError) ctx.log.warn(msg);
    lastError = msg;
  }

  async function pollState() {
    try {
      rawState = await backend.request<RawState>({ cmd: "state" });
      lastError = "";
    } catch (err) {
      failed("media state", err);
    }
    publishState();
    lookupArt();
    return state;
  }

  async function appVolume(payload: Partial<MediaAppVolumePayload> | undefined): Promise<MediaState> {
    const s = sessionOf(payload?.session);
    const client = isYtm(s.id) ? ytm : isSpotify(s.id) ? spotify : undefined;
    if (!client || client.link.status !== "ready") throw new ModuleError(tr(`${s.app} is not linked`, `${s.app} n'est pas relié`));
    const v = payload?.volume;
    const m = payload?.mute;
    if ((v !== undefined && (typeof v !== "number" || !Number.isFinite(v))) || (m !== undefined && typeof m !== "boolean")) {
      throw new ModuleError(tr("Invalid volume", "Volume invalide"));
    }
    try {
      await client.setVolume(v === undefined ? undefined : Math.max(0, Math.min(100, v)), m);
    } catch (err) {
      ctx.log.info(`volume of ${s.app}: ${(err as Error).message}`);
      publishState();
      throw new ModuleError(client.link.message ?? tr(`${s.app} did not accept the volume`, `${s.app} n'a pas accepté le volume`));
    }
    publishState();
    return state;
  }

  // ---- settings ----
  const settingsFile = () => path.join(ctx.dir, "settings.json");

  function loadSettings(): MediaSettings {
    const out: MediaSettings = { ytmPreciseVolume: null, ytmExponentialVolume: null };
    try {
      const raw = JSON.parse(fs.readFileSync(settingsFile(), "utf8")) as Partial<MediaSettings>;
      for (const k of ["ytmPreciseVolume", "ytmExponentialVolume"] as const) if (typeof raw[k] === "boolean") out[k] = raw[k];
    } catch {
      /* none yet */
    }
    return out;
  }

  function settingsState(): MediaSettingsState {
    const use = ytm.effective();
    const found = ytm.detected();
    return {
      settings: { ytmPreciseVolume: ytm.compat.precise, ytmExponentialVolume: ytm.compat.exponential },
      effective: { ytmPreciseVolume: use.precise, ytmExponentialVolume: use.exponential },
      detected: {
        ...(found.precise !== undefined ? { ytmPreciseVolume: found.precise } : {}),
        ...(found.exponential !== undefined ? { ytmExponentialVolume: found.exponential } : {}),
      },
    };
  }

  async function changeSettings(payload: Partial<MediaSettings> | undefined): Promise<MediaSettingsState> {
    if (payload && typeof payload === "object") {
      const next = { precise: ytm.compat.precise, exponential: ytm.compat.exponential };
      const keys = { ytmPreciseVolume: "precise", ytmExponentialVolume: "exponential" } as const;
      let changed = false;
      for (const [k, field] of Object.entries(keys) as [keyof MediaSettings, "precise" | "exponential"][]) {
        if (!(k in payload)) continue;
        const v = payload[k];
        if (v !== null && typeof v !== "boolean") throw new ModuleError(tr("Invalid setting", "Réglage invalide"));
        next[field] = v;
        changed = true;
      }
      if (changed) {
        ytm.setCompat(next);
        const saved: MediaSettings = { ytmPreciseVolume: next.precise, ytmExponentialVolume: next.exponential };
        await fsp.writeFile(settingsFile(), JSON.stringify(saved, null, 2), "utf8");
        await refreshLink();
      }
    }
    return settingsState();
  }

  async function connect(payload: Partial<MediaConnectPayload> | undefined) {
    const s = sessionOf(payload?.session);
    if (isYtm(s.id)) {
      // Waits for the user's answer in YouTube Music's dialog: answer the widget now.
      void ytm.connect().then(publishState);
    } else if (isSpotify(s.id)) {
      spotify.connect();
    } else {
      throw new ModuleError(tr(`${s.app} cannot be linked`, `${s.app} ne peut pas être relié`));
    }
    publishState();
    return null;
  }

  // ---- queue and playlists (linked players) ----
  function linkedSession(id: unknown) {
    const s = sessionOf(id);
    if (isYtm(s.id) && ytm.link.status === "ready") return { s, ytm: true as const };
    if (isSpotify(s.id) && spotify.link.status === "ready") return { s, ytm: false as const };
    throw new ModuleError(
      isYtm(s.id) || isSpotify(s.id)
        ? tr(`Link ${s.app} to see its queue`, `Relie ${s.app} pour voir sa file d'attente`)
        : tr("The queue works with YouTube Music and Spotify", "La file d'attente marche avec YouTube Music et Spotify"),
    );
  }

  /** A player's error, as the Edge shows it. */
  function playerError(app: string, err: unknown): ModuleError {
    if (err instanceof SpotifyError) return new ModuleError(err.message);
    ctx.log.info(`${app}: ${(err as Error).message}`);
    return new ModuleError(tr(`${app} did not answer`, `${app} n'a pas répondu`));
  }

  async function getQueue(payload: Partial<MediaQueuePayload> | undefined): Promise<MediaQueue> {
    const { s, ytm: isY } = linkedSession(payload?.session);
    let items: RawQueueItem[];
    try {
      items = isY ? await ytm.queue() : await spotify.queue();
    } catch (err) {
      throw playerError(s.app, err);
    }
    lastQueue = { session: s.id, items };
    return {
      session: s.id,
      items: items.map(({ art: a, ...rest }) => {
        const p = thumbs.register(a);
        return p ? { ...rest, art: p } : rest;
      }),
      canPlay: isY,
      canRemove: isY,
    };
  }

  /** Checks that index and id still name the same track of the queue the Edge shows. */
  function queueIndex(payload: Partial<MediaQueuePayload> | undefined, sessionId: string): number {
    const i = payload?.index;
    if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || typeof payload?.id !== "string" || lastQueue?.session !== sessionId || lastQueue.items[i]?.id !== payload?.id) {
      throw new ModuleError(tr("The queue changed: try again", "La file d'attente a changé : réessaie"));
    }
    return i;
  }

  async function queueAction(action: "play" | "remove", payload: Partial<MediaQueuePayload> | undefined): Promise<MediaQueue> {
    const { s, ytm: isY } = linkedSession(payload?.session);
    if (!isY) throw new ModuleError(tr(`${s.app} does not allow this`, `${s.app} ne le permet pas`));
    const i = queueIndex(payload, s.id);
    try {
      if (action === "play") await ytm.playIndex(i);
      else await ytm.removeIndex(i);
    } catch (err) {
      throw playerError(s.app, err);
    }
    // YouTube Music updates its queue a moment later.
    await new Promise((r) => setTimeout(r, 400));
    return getQueue({ session: s.id });
  }

  async function getPlaylists(payload: Partial<MediaQueuePayload> | undefined): Promise<MediaPlaylists> {
    const { s, ytm: isY } = linkedSession(payload?.session);
    if (isY) throw new ModuleError(tr("YouTube Music does not share its playlists", "YouTube Music ne partage pas ses playlists"));
    try {
      lastPlaylists = await spotify.playlists();
    } catch (err) {
      throw playerError(s.app, err);
    }
    return {
      session: s.id,
      items: lastPlaylists.map(({ art: a, ...rest }) => {
        const p = thumbs.register(a);
        return p ? { ...rest, art: p } : rest;
      }),
    };
  }

  async function playPlaylist(payload: Partial<MediaPlaylistPlayPayload> | undefined) {
    const { s, ytm: isY } = linkedSession(payload?.session);
    if (isY || !lastPlaylists.some((p) => p.id === payload?.id)) throw new ModuleError(tr("Unknown playlist", "Playlist inconnue"));
    try {
      await spotify.playPlaylist(payload!.id!);
    } catch (err) {
      throw playerError(s.app, err);
    }
    return null;
  }

  async function pollAudio() {
    try {
      rawAudio = await backend.request<RawAudio>({ cmd: "audio" });
    } catch (err) {
      failed("volume mixer", err);
    }
    publishAudio();
    return audio;
  }

  function sessionOf(id: unknown) {
    const sid = id === undefined || id === null ? state.current : id;
    const s = state.sessions.find((x) => x.id === sid);
    if (!s) throw new ModuleError(tr("Nothing is playing", "Aucune lecture en cours"));
    return s;
  }

  async function control(payload: Partial<MediaControlPayload> | undefined): Promise<MediaState> {
    const action = payload?.action;
    if (!ACTIONS.includes(action as MediaControlAction)) throw new ModuleError(tr("Unknown command", "Commande inconnue"));
    const session = sessionOf(payload?.session);
    let value: number | boolean | string | null = null;
    if (action === "seek") {
      if (typeof payload?.value !== "number" || !Number.isFinite(payload.value)) throw new ModuleError(tr("Invalid position", "Position invalide"));
      const raw = rawState.sessions?.find((s) => s.id === session.id);
      value = Math.max(0, Math.min(payload.value, session.duration)) + (raw?.start ?? 0);
    } else if (action === "shuffle") {
      value = typeof payload?.value === "boolean" ? payload.value : !session.shuffle;
    } else if (action === "repeat") {
      value = REPEATS.includes(payload?.value as MediaRepeat) ? (payload!.value as string) : "none";
    }
    try {
      await backend.request({ cmd: "control", session: session.id, action, value });
    } catch (err) {
      ctx.log.info(`media ${action} on ${session.id}: ${(err as Error).message}`);
      throw new ModuleError(tr(`${session.app} did not accept the command`, `${session.app} n'a pas accepté la commande`));
    }
    // Apps update their state a moment after the command.
    setTimeout(() => void pollState(), 250);
    setTimeout(() => void pollState(), 900);
    return pollState();
  }

  async function volume(payload: Partial<MediaVolumePayload> | undefined): Promise<MediaAudioState> {
    const target = payload?.target;
    if (target !== "master" && !audio.apps.some((a) => a.key === target)) {
      throw new ModuleError(tr("This app no longer plays sound", "Cette application ne joue plus de son"));
    }
    const v = payload?.volume;
    const m = payload?.mute;
    if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v))) throw new ModuleError(tr("Invalid volume", "Volume invalide"));
    if (m !== undefined && typeof m !== "boolean") throw new ModuleError(tr("Invalid volume", "Volume invalide"));
    try {
      await backend.request({ cmd: "set-volume", target, volume: v === undefined ? null : Math.max(0, Math.min(100, v)) / 100, mute: m ?? null });
    } catch (err) {
      ctx.log.info(`volume of ${target}: ${(err as Error).message}`);
      throw new ModuleError(tr("Cannot change the volume", "Impossible de changer le volume"));
    }
    return pollAudio();
  }

  async function getLyrics(payload: Partial<MediaLyricsPayload> | undefined): Promise<MediaLyrics> {
    const s = sessionOf(payload?.session);
    if (!s.title) throw new ModuleError(tr("No track title", "Pas de titre"));
    const key = lyricsKey(s);
    const cached = lyrics.get(key);
    if (cached) return cached;
    let job = lyricsJobs.get(key);
    if (!job) {
      job = fetchLyrics({ title: s.title, artist: s.artist, album: s.album, duration: s.duration }, opts.fetch)
        .then((l) => {
          lyrics.set(key, l);
          if (lyrics.size > LYRICS_CACHE) lyrics.delete(lyrics.keys().next().value!);
          return l;
        })
        .finally(() => lyricsJobs.delete(key));
      lyricsJobs.set(key, job);
    }
    try {
      return await job;
    } catch (err) {
      ctx.log.info(`lyrics of ${key}: ${(err as Error).message}`);
      throw new ModuleError(tr("Lyrics unavailable (no internet?)", "Paroles indisponibles (pas d'internet ?)"));
    }
  }

  /** Keeps the newest artwork files only. */
  async function pruneArt() {
    const files = await fsp.readdir(artDir).catch(() => [] as string[]);
    if (files.length <= ART_KEEP) return;
    const stats = await Promise.all(files.map(async (f) => ({ f, t: (await fsp.stat(path.join(artDir, f)).catch(() => undefined))?.mtimeMs ?? 0 })));
    stats.sort((a, b) => b.t - a.t);
    await Promise.all(stats.slice(ART_KEEP).map((s) => fsp.rm(path.join(artDir, s.f), { force: true })));
  }

  function stopTimers() {
    clearInterval(stateTimer);
    clearInterval(audioTimer);
    clearInterval(linkTimer);
    stateTimer = audioTimer = linkTimer = undefined;
  }

  return {
    info: { id: MEDIA_ID, name: "Media", version: "0.1.0" },

    start(context) {
      ctx = context;
      artDir = path.join(ctx.dir, "art");
      iconDir = path.join(ctx.dir, "icons");
      fs.mkdirSync(artDir, { recursive: true });
      fs.mkdirSync(iconDir, { recursive: true });
      backend = opts.backend ? opts.backend(artDir, ctx) : new MediaHelper(artDir, (line) => ctx.log.warn(`media.ps1: ${line}`));
      ytm = new YtmClient(ctx.dir, { fetch: opts.fetch, configFile: opts.ytmConfig });
      const saved = loadSettings();
      ytm.setCompat({ precise: saved.ytmPreciseVolume, exponential: saved.ytmExponentialVolume });
      spotify = new SpotifyClient(ctx.dir, { fetch: opts.fetch, openUrl: opts.openUrl ?? openInBrowser });
      thumbs = new ThumbRegistry(opts.fetch);
      art = new ArtResolver({
        dir: artDir,
        fetch: opts.fetch,
        colorOf: (file) => backend.request<string | null>({ cmd: "color", file }).then((c) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : undefined)),
        onFound: () => publishState(),
      });
      void pruneArt();
    },

    stop() {
      stopTimers();
      backend?.close();
    },

    onClientsChanged(count) {
      if (count > 0 && !stateTimer) {
        // Fresh widgets get everything again.
        sentState = sentAudio = "";
        void pollState().then(() => pollAudio());
        stateTimer = setInterval(() => void pollState(), STATE_MS);
        audioTimer = setInterval(() => void pollAudio(), AUDIO_MS);
        linkTimer = setInterval(() => void refreshLink(), YTM_MS);
      } else if (count === 0) {
        stopTimers();
      }
    },

    async handle(action, payload) {
      switch (action) {
        case "state":
          return stateTimer ? state : pollState();
        case "control":
          return control(payload as Partial<MediaControlPayload> | undefined);
        case "select": {
          const id = (payload as Partial<MediaSelectPayload> | undefined)?.session;
          if (id !== null && !state.sessions.some((s) => s.id === id)) throw new ModuleError(tr("This player is gone", "Ce lecteur n'est plus là"));
          pinned = id ?? null;
          publishState();
          return state;
        }
        case "audio":
          return audioTimer ? audio : pollAudio();
        case "volume":
          return volume(payload as Partial<MediaVolumePayload> | undefined);
        case "lyrics":
          return getLyrics(payload as Partial<MediaLyricsPayload> | undefined);
        case "app-volume":
          return appVolume(payload as Partial<MediaAppVolumePayload> | undefined);
        case "connect":
          return connect(payload as Partial<MediaConnectPayload> | undefined);
        case "queue":
          return getQueue(payload as Partial<MediaQueuePayload> | undefined);
        case "queue-play":
          return queueAction("play", payload as Partial<MediaQueuePayload> | undefined);
        case "queue-remove":
          return queueAction("remove", payload as Partial<MediaQueuePayload> | undefined);
        case "playlists":
          return getPlaylists(payload as Partial<MediaQueuePayload> | undefined);
        case "playlist-play":
          return playPlaylist(payload as Partial<MediaPlaylistPlayPayload> | undefined);
        case "settings":
          return changeSettings(payload as Partial<MediaSettings> | undefined);
        default:
          throw new ModuleError(tr(`Unknown action "${action}"`, `Action inconnue « ${action} »`));
      }
    },

    async http(subPath, req, res) {
      if (subPath.startsWith("/spotify/callback")) {
        const text = await spotify.callback(new URL(req.url ?? "/", "http://127.0.0.1").searchParams);
        publishState();
        const safe = text.replace(/[<>&]/g, "");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          `<!doctype html><meta charset="utf-8"><title>Raidtech Edge</title><body style="font:20px system-ui;background:#0b0d12;color:#e8ecf4;display:grid;place-items:center;height:90vh"><p>${safe}</p>`,
        );
        return true;
      }
      const thumb = THUMB_ROUTE_RE.exec(subPath);
      if (thumb) {
        const img = await thumbs.get(thumb[1]!).catch(() => undefined);
        if (img) res.writeHead(200, { "Content-Type": img.type, "Cache-Control": "max-age=86400" });
        else res.writeHead(404);
        res.end(img?.body);
        return true;
      }
      const artMatch = ART_ROUTE_RE.exec(subPath);
      const icon = artMatch ? undefined : ICON_ROUTE_RE.exec(subPath);
      if (!artMatch && !icon) return false;
      const file = artMatch ? path.join(artDir, artMatch[1]!) : path.join(iconDir, `${icon![1]}.png`);
      try {
        const data = await fsp.readFile(file);
        const type = artMatch && artMatch[2] === "jpg" ? "image/jpeg" : "image/png";
        // Names are content hashes: they never change.
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=31536000, immutable" });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end();
      }
      return true;
    },
  };
}
