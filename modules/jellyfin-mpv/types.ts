// What the PC side of the MPV Shim add-on tells the Edge.

export const MPV_ID = "jellyfin-mpv";

export interface MpvChapter {
  title: string;
  /** ms from the start. */
  at: number;
}

/** What mpv itself says, through the direct link. */
export interface MpvState {
  /** Nothing open in mpv. */
  idle: boolean;
  speed: number;
  /** ms; positive: later. */
  subDelay: number;
  audioDelay: number;
  /** 1 = normal size. */
  subScale: number;
  chapter?: number;
  chapters: MpvChapter[];
  /** "1920 × 1080 · hevc · d3d11va". */
  video?: string;
}

/** The direct link with mpv. */
export type MpvLink =
  /** Not set up: needs one line in MPV Shim's mpv.conf. */
  | "off"
  /** Set up; mpv is not open, or has not restarted since. */
  | "waiting"
  | "on"
  /** MPV Shim drives a separate mpv (mpv_ext): its own link is in use. */
  | "external";

export interface ShimState {
  installed: boolean;
  phase: "stopped" | "starting" | "running";
  /** MPV Shim's Jellyfin device id: how EdgeFin's players name it. */
  deviceId?: string;
  name?: string;
  link: MpvLink;
  /** Our line is in mpv.conf (one that was already there is never removed). */
  ours: boolean;
  /** The link was just set up while MPV Shim ran: it must restart. */
  restart: boolean;
  mpv?: MpvState;
}

/** The tweaks of mpv the Edge may ask for. */
export type MpvAction = "speed" | "sub-delay" | "audio-delay" | "sub-scale" | "chapter" | "frame-step" | "frame-back-step" | "stats" | "reset";
