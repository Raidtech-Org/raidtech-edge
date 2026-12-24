// Edge side: what the buttons and the island say, without Preact nor the hub, so node can test it.
import type { IslandLeading, IslandSpec } from "../../apps/widget/src/modules/types.ts";
import type { Capture } from "./types.ts";

export type Tr = (en: string, fr: string) => string;

// ---------- the buttons ----------

/** "hotsample": the enlarged screenshots, one button per factor and one press for all. */
export type Button = "clip" | "screenshot" | "hotsample" | "recording";
/** "silent": pressed, and nothing came back. */
export type Phase = "idle" | "working" | "saved" | "failed" | "silent";

export const SAVED_MS = 2000;
/** A reason takes longer to read than "Saved". */
export const FAILED_MS = 5000;
export const SILENT_MS = 15_000;
/** The game changes size twice, then a picture of up to 80 megapixels is written. */
export const SILENT_ENLARGED_MS = 40_000;

export interface Press {
  /** Pressed then, and no news since. */
  at?: number;
  /** For the recording: what was asked. */
  on?: boolean;
  /** For an enlarged screenshot: how many times. */
  factor?: number;
  /** For an enlarged screenshot: it will be a normal one. */
  plain?: boolean;
  /** How the last one ended. `message`: it failed. */
  end?: { at: number; message?: string };
}
export type Presses = Record<Button, Press>;

export const idle = (): Presses => ({ clip: {}, screenshot: {}, hotsample: {}, recording: {} });

export const press = (p: Presses, button: Button, now: number, what: { on?: boolean; factor?: number } = {}): Presses => ({
  ...p,
  [button]: { at: now, ...what },
});

/** The order was refused at once. */
export const refused = (p: Presses, button: Button, message: string, now: number): Presses => ({
  ...p,
  [button]: { factor: p[button].factor, end: { at: now, message } },
});

const waits = ({ at, factor }: Press, now: number) => buttonState({ at, factor }, now).phase !== "idle";

/** The enlarged screenshot that waits will be a normal one. */
export const notEnlarged = (p: Presses, now: number): Presses =>
  waits(p.hotsample, now) ? { ...p, hotsample: { ...p.hotsample, plain: true } } : p;

/**
 * What Captuwured tells: a capture saved (from here or a hotkey: its button says so), or a failure. It takes one
 * screenshot at a time: one saved is the enlarged one, if that waits. A failure does not say of what: it goes to the button pressed last among those that wait; none waits (or for too long), it is not `claimed`.
 */
export function settle(p: Presses, news: { capture: Capture } | { message: string }, now: number): { presses: Presses; claimed: boolean } {
  if ("capture" in news) {
    const { kind } = news.capture;
    if (kind === "screenshot" && waits(p.hotsample, now)) {
      const { factor, plain } = p.hotsample;
      return { presses: { ...p, hotsample: { factor, plain, end: { at: now } } }, claimed: true };
    }
    return { presses: { ...p, [kind]: { end: { at: now } } }, claimed: true };
  }
  let last: Button | undefined;
  for (const b of Object.keys(p) as Button[]) if (waits(p[b], now) && (!last || p[b].at! >= p[last].at!)) last = b;
  return last ? { presses: refused(p, last, news.message, now), claimed: true } : { presses: p, claimed: false };
}

/** The recording is on or off: what was asked of it is done. */
export const recordingNow = (p: Presses, on: boolean): Presses =>
  p.recording.at !== undefined && p.recording.on === on ? { ...p, recording: {} } : p;

export const linkLost = (_: Presses): Presses => idle();

export function buttonState({ at, factor, plain, end }: Press, now: number): { phase: Phase; message?: string } {
  if (at !== undefined) {
    const silent = at + (factor === undefined ? SILENT_MS : SILENT_ENLARGED_MS);
    if (now < silent) return { phase: "working" };
    return { phase: now < silent + FAILED_MS ? "silent" : "idle" };
  }
  if (end?.message !== undefined && now < end.at + FAILED_MS) return { phase: "failed", message: end.message };
  if (end && end.message === undefined && now < end.at + (plain ? FAILED_MS : SAVED_MS)) return { phase: "saved" };
  return { phase: "idle" };
}

// ---------- the island ----------

export const ISLAND_MS = 5000;

export type Notice = { capture: Capture } | { message: string };

/** The last thing to say, for 5 s. */
export function createNotices(onChange: () => void) {
  let current: { notice: Notice; key: string } | undefined;
  let count = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    if (!current) return;
    current = undefined;
    onChange();
  };
  return {
    get current() {
      return current;
    },
    show(notice: Notice) {
      clearTimeout(timer);
      current = { notice, key: `notice-${++count}` };
      timer = setTimeout(clear, ISLAND_MS);
      onChange();
    },
    clear,
  };
}

export function islandFor(
  current: { notice: Notice; key: string } | undefined,
  { tr, picture, icon }: { tr: Tr; picture(capture: Capture): string; icon: Extract<IslandLeading, { icon: unknown }>["icon"] },
): IslandSpec | null {
  if (!current) return null;
  const { notice, key } = current;
  const common = { key, priority: "info", notify: true, progress: ISLAND_MS } as const;
  // Next to other islands, the picture (or the icon) alone.
  const slim = { title: undefined, subtitle: undefined };
  if ("message" in notice)
    return { ...common, slim, tone: "danger", leading: { icon }, title: "Captuwured", subtitle: notice.message };
  const { capture } = notice;
  return {
    ...common,
    slim,
    leading: { image: picture(capture) },
    title: capture.kind === "clip" ? tr("Clip saved", "Clip enregistré") : tr("Screenshot saved", "Capture enregistrée"),
    subtitle: capture.game,
  };
}

// ---------- texts ----------

const two = (n: number) => String(n).padStart(2, "0");

/** The length of a clip: "1:00", "1:02:05". */
export function length(ms: number | null): string {
  if (ms === null) return "";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** What is kept while it records: "60 seconds", "2 minutes". */
export const kept = (seconds: number, tr: Tr): string =>
  seconds >= 120 && seconds % 60 === 0
    ? tr(`${seconds / 60} minutes`, `${seconds / 60} minutes`)
    : tr(`${seconds} seconds`, `${seconds} secondes`);

/** When a capture was taken ("YYYY-MM-DD HH:MM:SS", local time), as short as it can be. */
export function when(takenAt: string, now: Date, locale: string, tr: Tr): string {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d:\d\d)/.exec(takenAt);
  if (!m) return "";
  const time = m[4]!;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `${tr("Yesterday", "Hier")}, ${time}`;
  const year = day.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return `${day.toLocaleDateString(locale, { day: "numeric", month: "short", year })}, ${time}`;
}
