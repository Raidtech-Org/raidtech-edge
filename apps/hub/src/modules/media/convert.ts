import type { MediaAudioApp, MediaAudioState, MediaLyrics, MediaRepeat, MediaSession, MediaState, MediaStatus } from "@raidtech/protocol";

/** A session as media.ps1 reports it. */
export interface RawSession {
  id: string;
  app?: string | null;
  /** Icon source for the icon extractor (shell:AppsFolder\…, or an exe path). */
  iconSrc?: string | null;
  /** Process name, lowercase, when known. */
  proc?: string | null;
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  /** File name of the artwork in the art folder. */
  art?: string | null;
  color?: string | null;
  status?: string | null;
  start?: number;
  end?: number;
  position?: number;
  /** Epoch ms of the timeline's last update (0: unknown). */
  updated?: number;
  shuffle?: boolean | null;
  repeat?: string | null;
  can?: Partial<Record<"play" | "pause" | "toggle" | "next" | "previous" | "seek" | "shuffle" | "repeat", boolean>>;
}

export interface RawState {
  /** Helper's clock when it answered (epoch ms). */
  now?: number;
  current?: string | null;
  sessions?: RawSession[] | null;
}

export interface RawAudioApp {
  key: string;
  name?: string | null;
  path?: string | null;
  volume?: number;
  mute?: boolean;
  active?: boolean;
}

export interface RawAudio {
  device?: string | null;
  volume?: number;
  mute?: boolean;
  apps?: RawAudioApp[] | null;
}

const STATUSES: MediaStatus[] = ["playing", "paused", "stopped", "changing", "opened", "closed"];
const REPEATS: MediaRepeat[] = ["none", "track", "list"];

/** Lowercase letters and digits only, for loose name matching ("YouTube Music" = "youtube music"). */
export const simplify = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The volume mixer's app that plays this session: same process, else same name. */
export function audioKeyOf(session: RawSession, apps: RawAudioApp[]): string | undefined {
  if (session.proc && apps.some((a) => a.key === session.proc)) return session.proc;
  const names = [session.app, session.id.replace(/\.exe$/i, "")].filter(Boolean).map((n) => simplify(n!));
  for (const a of apps) {
    const candidates = [a.key, a.name ?? ""].map(simplify).filter(Boolean);
    if (candidates.some((c) => names.includes(c))) return a.key;
  }
  for (const a of apps) {
    const c = simplify(a.name ?? a.key);
    if (c.length >= 4 && names.some((n) => n.length >= 4 && (n.includes(c) || c.includes(n)))) return a.key;
  }
  return undefined;
}

export interface ConvertOptions {
  /** Hub URL of an icon source, if it is extracted already. */
  iconUrl(src: string): string | undefined;
  artBase: string;
  audioApps: RawAudioApp[];
  /** Local clock now, to place positions the app never timestamped. */
  now: number;
}

export function toSession(raw: RawSession, opts: ConvertOptions): MediaSession {
  const start = raw.start ?? 0;
  const end = raw.end ?? 0;
  const status = STATUSES.includes(raw.status as MediaStatus) ? (raw.status as MediaStatus) : "stopped";
  const can = raw.can ?? {};
  const s: MediaSession = {
    id: raw.id,
    app: raw.app || raw.id.replace(/\.exe$/i, ""),
    title: raw.title ?? "",
    artist: raw.artist ?? "",
    album: raw.album ?? "",
    status,
    duration: Math.max(0, end - start),
    position: Math.max(0, (raw.position ?? 0) - start),
    positionAt: raw.updated && raw.updated > 0 ? raw.updated : opts.now,
    can: {
      play: !!(can.play || can.toggle),
      pause: !!(can.pause || can.toggle),
      next: !!can.next,
      previous: !!can.previous,
      seek: !!can.seek && end > start,
      shuffle: !!can.shuffle,
      repeat: !!can.repeat,
    },
  };
  const icon = raw.iconSrc ? opts.iconUrl(raw.iconSrc) : undefined;
  if (icon) s.icon = icon;
  if (raw.art && /^[a-f0-9]{40}\.(png|jpg)$/.test(raw.art)) s.art = opts.artBase + raw.art;
  if (raw.color && /^#[0-9a-f]{6}$/i.test(raw.color)) s.color = raw.color;
  if (typeof raw.shuffle === "boolean") s.shuffle = raw.shuffle;
  if (REPEATS.includes(raw.repeat as MediaRepeat)) s.repeat = raw.repeat as MediaRepeat;
  const audio = audioKeyOf(raw, opts.audioApps);
  if (audio) s.audio = audio;
  return s;
}

/** Sessions worth showing: an app that closed its player, or never said anything, is left out. */
const useful = (s: MediaSession) => s.status !== "closed" && (s.title !== "" || s.status === "playing");

/**
 * The session the Edge controls: the one the user picked, else the one Windows shows,
 * else one that plays, else the first.
 */
export function pickCurrent(sessions: MediaSession[], pinned: string | null, system: string | null | undefined): string | null {
  if (pinned && sessions.some((s) => s.id === pinned)) return pinned;
  const sys = sessions.find((s) => s.id === system);
  const playing = sessions.find((s) => s.status === "playing");
  if (sys && (sys.status === "playing" || !playing)) return sys.id;
  return (playing ?? sessions[0])?.id ?? null;
}

export function toState(raw: RawState, pinned: string | null, opts: ConvertOptions): MediaState {
  const sessions = (raw.sessions ?? []).filter((s) => s && typeof s.id === "string").map((s) => toSession(s, opts)).filter(useful);
  const current = pickCurrent(sessions, pinned, raw.current);
  return { sessions, current, pinned: !!pinned && current === pinned };
}

const pct = (v: number | undefined) => Math.round(Math.max(0, Math.min(1, v ?? 0)) * 100);

export function toAudio(raw: RawAudio, systemName: string, iconUrl: (src: string) => string | undefined): MediaAudioState {
  const apps: MediaAudioApp[] = (raw.apps ?? [])
    .filter((a) => a && typeof a.key === "string")
    .map((a) => {
      const app: MediaAudioApp = {
        key: a.key,
        name: a.key === "system" ? systemName : a.name || a.key,
        volume: pct(a.volume),
        mute: !!a.mute,
        active: !!a.active,
      };
      const icon = a.path ? iconUrl(a.path) : undefined;
      if (icon) app.icon = icon;
      return app;
    })
    // Apps making sound first, Windows' sounds last.
    .sort((x, y) => Number(y.key !== "system") - Number(x.key !== "system") || Number(y.active) - Number(x.active));
  const state: MediaAudioState = { volume: pct(raw.volume), mute: !!raw.mute, apps };
  if (raw.device) state.device = raw.device;
  return state;
}

/** "[01:23.45] text" lines -> time-synced lines (ms), sorted. Lines without a time are dropped. */
export function parseLrc(text: string): { time: number; text: string }[] {
  const lines: { time: number; text: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (stamps.length === 0) continue;
    const words = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) {
      const time = Math.round((Number(m[1]) * 60 + Number(m[2]!.replace(":", "."))) * 1000);
      lines.push({ time, text: words });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** lrclib.net answer -> MediaLyrics. */
export function toLyrics(key: string, rec: { instrumental?: boolean; syncedLyrics?: string | null; plainLyrics?: string | null } | undefined): MediaLyrics {
  if (!rec) return { key, found: false };
  const out: MediaLyrics = { key, found: true };
  if (rec.instrumental) out.instrumental = true;
  if (rec.syncedLyrics) {
    const synced = parseLrc(rec.syncedLyrics);
    if (synced.length) out.synced = synced;
  }
  if (rec.plainLyrics) out.plain = rec.plainLyrics;
  if (!out.synced && !out.plain && !out.instrumental) out.found = false;
  return out;
}
