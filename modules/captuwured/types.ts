// Shared by the PC side and the Edge. The messages of the pipe are Captuwured's: `messages.json` holds one of each,
// written by its own tests (app/src-tauri/src/remote/messages.json) and copied here as it is.

export const CAPTUWURED_ID = "captuwured";
/** The version of the link this Edge speaks. */
export const PROTOCOL = 1;

/** "unsupported": this Captuwured speaks a newer version of the link. */
export type LinkState = "closed" | "open" | "unsupported";

export interface Status {
  /** The engine runs (it may be waiting for a game). */
  running: boolean;
  /** Why it does not. */
  error: string | null;
  game: string | null;
  recording: boolean;
  /** How many seconds are kept while it records. */
  seconds: number | null;
}

/** A clip or a screenshot of the library: an id, never a path. */
export interface Capture {
  media: number;
  kind: "clip" | "screenshot";
  game: string;
  /** Local time, "YYYY-MM-DD HH:MM:SS". */
  taken_at: string;
  duration_ms: number | null;
  favourite: boolean;
}

/**
 * Where its picture is, after `CaptuwuredState.pictures`. With when it was taken: the library gives the id of its last
 * capture again once that one is deleted, and the pictures are kept.
 */
export const picturePath = (size: "thumb" | "large", c: Capture) => `/${size}/${c.media}/${c.taken_at.replace(/\D/g, "") || 0}`;

export type Order =
  | { do: "clip" }
  | { do: "screenshot" }
  | { do: "hotsample"; factor: number }
  | { do: "recording"; on: boolean }
  | { do: "recent"; count: number }
  | { do: "thumb"; media: number; large: boolean }
  | { do: "open"; media: number };

export interface Answer {
  ok: boolean;
  error?: string;
  recent?: Capture[];
  /** Base64. */
  jpeg?: string;
}

export type LinkEvent =
  | ({ event: "status" } & Status)
  | ({ event: "saved" } & Capture)
  | { event: "failed"; message: string }
  /** The enlarged screenshot asked will be a normal one: the game did not follow. "saved" comes next. */
  | { event: "not_enlarged" }
  | { event: "library" };

/** What the Edge shows. */
export interface CaptuwuredState {
  link: LinkState;
  status: Status | null;
  /** How many times larger it can take a screenshot. None: a Captuwured from before that order. */
  factors: number[];
  /** The latest first. */
  recent: Capture[];
  /** Where the pictures are on the hub, secret included (`picturePath`). */
  pictures: string;
}
