// FlareSync's (and DiverLink's) pop-up queue for the island, without the DOM (tested from apps/hub/test). A pop-up's time only runs
// while an island is on screen to show it: under RaiderFlare's raid pill, its reminder, on the FlareSync tab or on
// RaiderFlare's settings pages, nobody draws FlareSync's island, so the pop-up waits for one, but not for ever: one
// that waited longer than `maxAgeMs` is old news and is dropped unseen.
import type { FlarePopup } from "./types.ts";

export interface PopupTimers { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void; now(): number }

export interface PopupQueue<P = FlarePopup> {
  /** Adds a refresh's new pop-ups (the newest shows first; at most `max` wait). */
  add(popups: P[]): void;
  /** The pop-up to show now, if any. */
  current(): P | undefined;
  /** Closes the pop-up shown (the next one, if any, follows). */
  drop(): void;
  /** An island able to show pop-ups is on screen; call the returned function when it goes. */
  watch(): () => void;
}

/** Below this, a paused pop-up gets this much again when an island comes back (it would only flash). */
const MIN_LEFT_MS = 1500;

export function createPopupQueue<P = FlarePopup>(opts: { ms: number; max: number; maxAgeMs: number; timers: PopupTimers; onChange(): void }): PopupQueue<P> {
  const { ms, max, maxAgeMs, timers, onChange } = opts;
  type Entry = { p: P; at: number };
  let queue: Entry[] = [];
  let shown: Entry | undefined;
  /** The shown pop-up has been on screen already (its age no longer matters). */
  let seen = false;
  let left = 0;
  let timer: unknown;
  let startedAt = 0;
  let viewers = 0;

  const stale = (e: Entry) => timers.now() - e.at > maxAgeMs;

  function stop() {
    if (timer === undefined) return;
    timers.clear(timer);
    timer = undefined;
    left = Math.max(MIN_LEFT_MS, left - (timers.now() - startedAt));
  }

  function run() {
    if (!shown || viewers <= 0 || timer !== undefined) return;
    seen = true;
    startedAt = timers.now();
    timer = timers.set(() => {
      timer = undefined;
      shown = undefined;
      onChange();
      pump();
    }, left);
  }

  /** Drops what waited too long: the queue, and the pop-up in front if no island ever showed it. */
  function expire() {
    queue = queue.filter((e) => !stale(e));
    if (shown && !seen && timer === undefined && stale(shown)) {
      shown = undefined;
      onChange();
    }
  }

  function pump() {
    expire();
    if (!shown && queue.length) {
      shown = queue.pop(); // newest first
      seen = false;
      left = ms;
      onChange();
    }
    run();
  }

  return {
    add(popups) {
      if (!popups.length) return;
      const at = timers.now();
      queue = [...queue, ...popups.map((p) => ({ p, at }))].slice(-max);
      pump();
    },
    // One that waited too long unseen is not offered (the next watch() or add() clears it out).
    current: () => (shown && !seen && timer === undefined && stale(shown) ? undefined : shown?.p),
    drop() {
      if (timer !== undefined) timers.clear(timer);
      timer = undefined;
      shown = undefined;
      onChange();
      pump();
    },
    watch() {
      viewers++;
      pump();
      let done = false;
      return () => {
        if (done) return;
        done = true;
        viewers--;
        if (viewers <= 0) stop();
      };
    },
  };
}
