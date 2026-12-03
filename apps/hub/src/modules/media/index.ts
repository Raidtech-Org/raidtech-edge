import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  MEDIA_ID,
  type MediaAudioState,
  type MediaControlAction,
  type MediaControlPayload,
  type MediaLyrics,
  type MediaLyricsPayload,
  type MediaRepeat,
  type MediaSelectPayload,
  type MediaState,
  type MediaVolumePayload,
} from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { extractIcons, iconKey } from "../launcher/icons.ts";
import { toAudio, toState, type RawAudio, type RawState } from "./convert.ts";
import { MediaHelper, type MediaBackend } from "./helper.ts";
import { fetchLyrics, lyricsKey } from "./lyrics.ts";

const STATE_MS = 1000;
const AUDIO_MS = 2000;
/** Artwork files kept on disk (the newest). */
const ART_KEEP = 300;
const LYRICS_CACHE = 100;

const ART_ROUTE_RE = /^\/art\/([a-f0-9]{40}\.(png|jpg))$/;
const ICON_ROUTE_RE = /^\/icons\/([a-f0-9]{40})\.png$/;
const ACTIONS: MediaControlAction[] = ["toggle", "play", "pause", "next", "previous", "seek", "shuffle", "repeat"];
const REPEATS: MediaRepeat[] = ["none", "track", "list"];

export interface MediaModuleOptions {
  /** Replaces media.ps1 (tests). */
  backend?: (artDir: string, ctx: ModuleContext) => MediaBackend;
  fetch?: typeof fetch;
  /** Replaces the icon extractor (tests). */
  extract?: typeof extractIcons;
}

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
    return toState(rawState, pinned, { iconUrl, artBase: `/m/${MEDIA_ID}/art/`, audioApps: rawAudio.apps ?? [], now: Date.now() });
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
    return state;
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
    stateTimer = audioTimer = undefined;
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
        default:
          throw new ModuleError(tr(`Unknown action "${action}"`, `Action inconnue « ${action} »`));
      }
    },

    async http(subPath, _req, res) {
      const art = ART_ROUTE_RE.exec(subPath);
      const icon = art ? undefined : ICON_ROUTE_RE.exec(subPath);
      if (!art && !icon) return false;
      const file = art ? path.join(artDir, art[1]!) : path.join(iconDir, `${icon![1]}.png`);
      try {
        const data = await fsp.readFile(file);
        const type = art && art[2] === "jpg" ? "image/jpeg" : "image/png";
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
