// FlareSync's pop-up queue for the island, without the DOM (tested from apps/hub/test). A pop-up's time only runs
// while an island is on screen to show it: under RaiderFlare's raid pill, its reminder, on the FlareSync tab or on
// RaiderFlare's settings pages, nobody draws FlareSync's island, so the pop-up waits for one.
import type { FlarePopup } from "./types.ts";

export interface PopupTimers { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void; now(): number }

export interface PopupQueue {
  /** Adds a refresh's new pop-ups (the newest shows first; at most `max` wait). */
  add(popups: FlarePopup[]): void;
  /** The pop-up to show now, if any. */
  current(): FlarePopup | undefined;
  /** Closes the pop-up shown (the next one, if any, follows). */
  drop(): void;
  /** An island able to show pop-ups is on screen; call the returned function when it goes. */
  watch(): () => void;
}

/** Below this, a paused pop-up gets this much again when an island comes back (it would only flash). */
const MIN_LEFT_MS = 1500;

export function createPopupQueue(opts: { ms: number; max: number; timers: PopupTimers; onChange(): void }): PopupQueue {
  const { ms, max, timers, onChange } = opts;
  let queue: FlarePopup[] = [];
  let shown: FlarePopup | undefined;
  let left = 0;
  let timer: unknown;
  let startedAt = 0;
  let viewers = 0;

  function stop() {
    if (timer === undefined) return;
    timers.clear(timer);
    timer = undefined;
    left = Math.max(MIN_LEFT_MS, left - (timers.now() - startedAt));
  }

  function run() {
    if (!shown || viewers <= 0 || timer !== undefined) return;
    startedAt = timers.now();
    timer = timers.set(() => {
      timer = undefined;
      shown = undefined;
      onChange();
      pump();
    }, left);
  }

  function pump() {
    if (!shown && queue.length) {
      shown = queue.pop(); // newest first
      left = ms;
      onChange();
    }
    run();
  }

  return {
    add(popups) {
      if (!popups.length) return;
      queue = [...queue, ...popups].slice(-max);
      pump();
    },
    current: () => shown,
    drop() {
      if (timer !== undefined) timers.clear(timer);
      timer = undefined;
      shown = undefined;
      onChange();
      pump();
    },
    watch() {
      viewers++;
      run();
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
