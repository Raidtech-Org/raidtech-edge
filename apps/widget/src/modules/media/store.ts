import { useEffect, useReducer } from "preact/hooks";
import {
  MEDIA_ID,
  type MediaAudioState,
  type MediaControlAction,
  type MediaControlPayload,
  type MediaPlaylists,
  type MediaQueue,
  type MediaRepeat,
  type MediaSession,
  type MediaSettings,
  type MediaSettingsState,
  type MediaState,
  type MediaVolumePayload,
} from "@raidtech/protocol";
import { useNow } from "../../hooks.ts";
import { hub } from "../../hub.ts";

/**
 * Media state shared by the media view and the home card: one copy, updated by the hub's
 * events and by the answers to our own commands (fresher than waiting for the next event).
 */
let media: MediaState | undefined;
let audio: MediaAudioState | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

function setMedia(s: MediaState) {
  media = s;
  notify();
}
function setAudio(a: MediaAudioState) {
  audio = a;
  notify();
}

hub.on<MediaState>(MEDIA_ID, "state", setMedia);
hub.on<MediaAudioState>(MEDIA_ID, "audio", setAudio);
hub.onStatus(() => {
  if (hub.status !== "online" || !hub.hasModule(MEDIA_ID)) return;
  hub.request<MediaState>(MEDIA_ID, "state").then(setMedia, () => {});
  hub.request<MediaAudioState>(MEDIA_ID, "audio").then(setAudio, () => {});
});

function useStore() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump as () => void);
    // Opened while the hub was already online: ask once.
    if (!media && hub.status === "online" && hub.hasModule(MEDIA_ID)) hub.request<MediaState>(MEDIA_ID, "state").then(setMedia, () => {});
    if (!audio && hub.status === "online" && hub.hasModule(MEDIA_ID)) hub.request<MediaAudioState>(MEDIA_ID, "audio").then(setAudio, () => {});
    return () => void listeners.delete(bump as () => void);
  }, []);
}

export function useMedia(): { state: MediaState | undefined; session: MediaSession | undefined } {
  useStore();
  return { state: media, session: media?.sessions.find((s) => s.id === media!.current) };
}

export function useAudio(): MediaAudioState | undefined {
  useStore();
  return audio;
}

export const isPlaying = (s: MediaSession | undefined) => s?.status === "playing";

/** Where the track is now: the hub gives the position at a moment, it moves on while playing. */
export function positionOf(s: MediaSession, now = Date.now()): number {
  const p = s.status === "playing" ? s.position + Math.max(0, now - s.positionAt) : s.position;
  return s.duration > 0 ? Math.min(p, s.duration) : p;
}

/** Live position, re-rendered a few times per second while playing. */
export function usePosition(s: MediaSession | undefined, ms = 250): number {
  useNow(isPlaying(s) ? ms : 60_000);
  return s ? positionOf(s) : 0;
}

export function control(action: MediaControlAction, value?: number | boolean | MediaRepeat, session?: string): Promise<MediaState> {
  const payload: MediaControlPayload = { action };
  if (value !== undefined) payload.value = value;
  if (session) payload.session = session;
  // Optimistic play / pause: the button answers at once.
  if (media && (action === "toggle" || action === "play" || action === "pause")) {
    const id = session ?? media.current;
    setMedia({
      ...media,
      sessions: media.sessions.map((s) => {
        if (s.id !== id) return s;
        const play = action === "play" || (action === "toggle" && s.status !== "playing");
        return { ...s, status: play ? "playing" : "paused", position: positionOf(s), positionAt: Date.now() };
      }),
    });
  }
  return hub.request<MediaState>(MEDIA_ID, "control", payload).then((s) => {
    setMedia(s);
    return s;
  });
}

export function select(session: string | null): Promise<MediaState> {
  return hub.request<MediaState>(MEDIA_ID, "select", { session }).then((s) => {
    setMedia(s);
    return s;
  });
}

export function setVolume(target: string, change: Omit<MediaVolumePayload, "target">): Promise<MediaAudioState> {
  // Optimistic, so a slider or a mute button does not jump back while the hub answers.
  if (audio) {
    const patch = (o: { volume: number; mute: boolean }) => ({ ...o, ...(change.volume !== undefined && { volume: change.volume }), ...(change.mute !== undefined && { mute: change.mute }) });
    setAudio(target === "master" ? { ...audio, ...patch(audio) } : { ...audio, apps: audio.apps.map((a) => (a.key === target ? { ...a, ...patch(a) } : a)) });
  }
  return hub.request<MediaAudioState>(MEDIA_ID, "volume", { target, ...change }).then((a) => {
    setAudio(a);
    return a;
  });
}

/** The player's own volume (YouTube Music, Spotify once linked), not the Windows mixer's. */
export function setAppVolume(session: string, change: { volume?: number; mute?: boolean }): Promise<MediaState> {
  if (media) {
    setMedia({
      ...media,
      sessions: media.sessions.map((s) => (s.id === session && s.appVolume ? { ...s, appVolume: { ...s.appVolume, ...change } } : s)),
    });
  }
  return hub.request<MediaState>(MEDIA_ID, "app-volume", { session, ...change }).then((s) => {
    setMedia(s);
    return s;
  });
}

/** Links the player: YouTube Music shows an "allow" dialog, Spotify opens its sign-in in the PC's browser. */
export function connectPlayer(session: string): Promise<unknown> {
  return hub.request(MEDIA_ID, "connect", { session }, 10_000);
}

/** Queue of a linked player (YouTube Music, Spotify): asked when the panel opens, not pushed. */
export const getQueue = (session: string) => hub.request<MediaQueue>(MEDIA_ID, "queue", { session }, 15_000);
export const playQueueItem = (session: string, index: number, id: string) => hub.request<MediaQueue>(MEDIA_ID, "queue-play", { session, index, id }, 15_000);
export const removeQueueItem = (session: string, index: number, id: string) => hub.request<MediaQueue>(MEDIA_ID, "queue-remove", { session, index, id }, 15_000);
export const getPlaylists = (session: string) => hub.request<MediaPlaylists>(MEDIA_ID, "playlists", { session }, 15_000);
export const playPlaylist = (session: string, id: string) => hub.request(MEDIA_ID, "playlist-play", { session, id }, 15_000);
/** Reads the media settings; with a change, saves it first. */
export const mediaSettings = (change?: Partial<MediaSettings>) => hub.request<MediaSettingsState>(MEDIA_ID, "settings", change ?? {});

/** 83000 -> "1:23", 3723000 -> "1:02:03". */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Full hub URL of a path the hub gave (artwork, icons). */
export { HUB_HTTP } from "../../hub.ts";
