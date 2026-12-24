// The player on the Xeneon: one <video>, kept for as long as something plays and lent to the page that shows it. Music
// goes on while another view is on screen; a film waits, and goes on when it is back.
//
// Started by view.ts only: an add-on bundles its own copy of store.ts, and must not play a second time.
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { CLIENT_ID, emit, hereRequest, pic, setHere, setHereError } from "./store.ts";
import type { JfCan, JfHere, JfNow, JfState } from "./types.ts";

const REPORT_MS = 10_000;
const VOLUME_KEY = "jf-volume";
/** Under this far in, Previous goes to the item before; past it, to its beginning. */
const RESTART_MS = 5000;

/** What is used of hls.js (its "light" build, a file of this Edge loaded when a stream needs it). */
interface Hls {
  loadSource(url: string): void;
  attachMedia(el: HTMLMediaElement): void;
  on(event: string, cb: (event: string, data: { fatal: boolean; type: string; details: string }) => void): void;
  startLoad(): void;
  recoverMediaError(): void;
  destroy(): void;
}
type HlsClass = new (config: Record<string, unknown>) => Hls;

let el: HTMLVideoElement | undefined;
let holder: HTMLElement | undefined;
let shown: HTMLElement | undefined;
let here: JfHere | undefined;
let hls: Hls | undefined;
let subs: HTMLTrackElement | undefined;
/** Paused by us because nobody sees it. */
let waiting = false;
let buffering = false;
let pausedAt = 0;
let ticker: number | undefined;
let volumeTimer: number | undefined;

let can: JfCan | undefined;
export function whatItPlays(): JfCan {
  if (can) return can;
  const v = document.createElement("video");
  const file = (t: string) => v.canPlayType(t) !== "";
  const part = (t: string) => typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(t);
  can = {
    mkv: file('video/x-matroska; codecs="avc1.640028, mp4a.40.2"') || file("video/x-matroska"),
    hevc: file('video/mp4; codecs="hvc1.2.4.L153.B0"') && part('video/mp4; codecs="hvc1.2.4.L153.B0"'),
    av1: file('video/mp4; codecs="av01.0.08M.10"') && part('video/mp4; codecs="av01.0.08M.10"'),
    ac3: file('audio/mp4; codecs="ac-3"'),
    eac3: file('audio/mp4; codecs="ec-3"'),
  };
  return can;
}

let hlsClass: Promise<HlsClass> | undefined;
function loadHls(): Promise<HlsClass> {
  return (hlsClass ??= new Promise<HlsClass>((ok, no) => {
    const s = document.createElement("script");
    s.src = `${HUB_HTTP}/m/jellyfin/hls.js`;
    s.onload = () => ok((window as unknown as { Hls: HlsClass }).Hls);
    s.onerror = () => {
      hlsClass = undefined;
      no(new Error("hls.js"));
    };
    document.head.append(s);
  }));
}

const position = () => (el && el.readyState > 0 ? el.currentTime * 1000 : (here?.now.position ?? 0));

function say(what: string, value?: number) {
  if (!here || !el) return;
  void hereRequest({ key: here.key, what, value, position: position(), paused: el.paused, volume: el.volume * 100, muted: el.muted });
}

function element(): HTMLVideoElement {
  if (el) return el;
  const v = (el = document.createElement("video"));
  v.playsInline = true;
  v.preload = "auto";
  v.crossOrigin = "anonymous";
  v.disablePictureInPicture = true;
  const kept = Number(localStorage.getItem(VOLUME_KEY) ?? 1);
  v.volume = kept >= 0 && kept <= 1 ? kept : 1;
  holder = document.createElement("div");
  holder.hidden = true;
  holder.append(v);
  document.body.append(holder);

  // Events of a stream being taken away are not about what plays.
  const on = (name: string, cb: () => void) => v.addEventListener(name, () => here && v.currentSrc && cb());
  on("play", () => {
    say("progress");
    emit();
  });
  on("pause", () => {
    pausedAt = Date.now();
    // At the end, "ended" follows.
    if (!v.ended) say("progress");
    emit();
  });
  on("seeked", () => {
    say("progress");
    emit();
  });
  on("waiting", () => {
    buffering = true;
    emit();
  });
  for (const name of ["playing", "canplay"])
    on(name, () => {
      if (!buffering) return;
      buffering = false;
      emit();
    });
  on("loadedmetadata", emit);
  on("resize", emit);
  on("volumechange", () => {
    localStorage.setItem(VOLUME_KEY, String(v.volume));
    clearTimeout(volumeTimer);
    volumeTimer = window.setTimeout(() => say("progress"), 500);
    emit();
  });
  on("ended", () => say("ended"));
  on("error", () => {
    // hls.js handles its own.
    if (hls) return;
    buffering = false;
    say("failed");
    emit();
  });
  return v;
}

function unload() {
  hls?.destroy();
  hls = undefined;
  subs?.remove();
  subs = undefined;
  waiting = false;
  buffering = false;
  clearInterval(ticker);
  clearTimeout(volumeTimer);
  if (!el) return;
  el.pause();
  el.removeAttribute("src");
  el.load();
}

function start(v: HTMLVideoElement) {
  // Refused without a touch first (the page was reloaded): it waits for Play.
  v.play().catch(() => emit());
}

async function load(h: JfHere) {
  unload();
  here = h;
  const v = element();
  buffering = true;
  pausedAt = Date.now();
  setHereError(undefined);
  ticker = window.setInterval(() => say("progress"), REPORT_MS);
  showSubs(h.subs);
  if ("mediaSession" in navigator) {
    const art = pic(h.now.poster);
    // What Windows (and the hub's Media view) shows of it.
    navigator.mediaSession.metadata = new MediaMetadata({ title: h.now.title, artist: h.now.subtitle ?? "", artwork: art ? [{ src: new URL(art, location.href).href }] : [] });
  }
  const from = h.now.position / 1000;
  if (!h.hls) {
    v.src = HUB_HTTP + h.url;
    if (from) v.currentTime = from;
    return start(v);
  }
  let made: HlsClass;
  try {
    made = await loadHls();
  } catch {
    return say("failed");
  }
  if (here?.key !== h.key) return;
  // The server converts as it goes: the first part, and a jump, may take a while.
  const slow = { maxTimeToFirstByteMs: 60_000, maxLoadTimeMs: 120_000, timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 }, errorRetry: { maxNumRetry: 4, retryDelayMs: 1000, maxRetryDelayMs: 8000 } };
  const x = (hls = new made({ startPosition: from, maxBufferLength: 30, maxMaxBufferLength: 60, backBufferLength: 30, fragLoadPolicy: { default: slow }, manifestLoadPolicy: { default: slow }, playlistLoadPolicy: { default: slow } }));
  let mended = false;
  x.on("hlsError", (_e, d) => {
    if (!d.fatal || hls !== x) return;
    if (d.type === "mediaError" && !mended) {
      mended = true;
      return x.recoverMediaError();
    }
    say("failed");
  });
  x.loadSource(new URL(HUB_HTTP + h.url, location.href).href);
  x.attachMedia(v);
  start(v);
}

function showSubs(path: string | undefined) {
  subs?.remove();
  subs = undefined;
  if (!path) return;
  subs = document.createElement("track");
  subs.kind = "subtitles";
  subs.src = HUB_HTTP + path;
  element().append(subs);
  subs.track.mode = "showing";
}

/** Follows what the hub says plays on this page. */
function follow(s: JfState | undefined) {
  // The hub is away: what is loaded plays on, and it is asked again when it is back.
  if (!s) return;
  const h = s.here?.client === CLIENT_ID ? s.here : undefined;
  if (!h) {
    if (!here) return;
    here = undefined;
    unload();
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    return;
  }
  if (h.key !== here?.key) return void load(h);
  const before = here.subs;
  here = h;
  if (before !== h.subs) showSubs(h.subs);
}

/** What plays, as it is right now: the element knows better than the hub. */
function live(): JfNow | undefined {
  if (!here || !el) return undefined;
  const paused = el.paused && !buffering;
  return { ...here.now, position: position(), at: paused ? pausedAt : Date.now(), paused, volume: Math.round(el.volume * 100), muted: el.muted };
}

const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
function command(name: string, value?: number | boolean) {
  if (!here || !el) return;
  const v = el;
  const n = typeof value === "number" ? value : 0;
  const end = here.now.duration ? here.now.duration - 1000 : Number.MAX_SAFE_INTEGER;
  const seek = (to: number) => {
    v.currentTime = clamp(to, end) / 1000;
    emit();
  };
  switch (name) {
    case "playpause": {
      const pause = typeof value === "boolean" ? value : !v.paused;
      waiting = false;
      if (pause) v.pause();
      else start(v);
      return;
    }
    case "seek":
      return seek(n);
    case "skip":
      return seek(position() + n);
    case "volume":
      v.muted = false;
      v.volume = clamp(n, 100) / 100;
      return;
    case "mute":
      v.muted = value === true;
      return;
    case "previous":
      if (here.first || position() > RESTART_MS) return seek(0);
      return say("previous");
    default:
      return say(name, typeof value === "number" ? value : undefined);
  }
}

/** Lends the picture to `box` until the function returned is called. */
export function showIn(box: HTMLElement): () => void {
  const v = element();
  shown = box;
  box.prepend(v);
  if (waiting) {
    waiting = false;
    start(v);
  }
  return () => {
    if (shown !== box) return;
    shown = undefined;
    holder!.append(v);
    if (here?.video && !v.paused) {
      waiting = true;
      v.pause();
    }
  };
}
export const isBuffering = () => buffering;
/** The picture's own shape, once known. */
export const filmRatio = () => (el?.videoWidth && el.videoHeight ? el.videoWidth / el.videoHeight : 16 / 9);

/** To call once, by the Edge itself. */
export function startPlayer() {
  setHere({ follow, live, command, can: whatItPlays });
}
