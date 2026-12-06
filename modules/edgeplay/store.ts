// Edge side: the library shared by the view, the sheet, the island and the Edges tile (one subscription and one
// request, whatever the number of components).
import { useEffect, useReducer } from "preact/hooks";
import * as hooks from "../../apps/widget/src/hooks.ts";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { hub } from "../../apps/widget/src/hub.ts";
import type { ModuleGlance } from "../../apps/widget/src/modules/types.ts";
import { useNav } from "../../apps/widget/src/shell/nav.ts";
import { formatClock } from "./format.ts";
import { EDGEPLAY_ID, type EdgePlayState, type GameView, type Running } from "./types.ts";
import { calmClass } from "./viewlogic.ts";

let state: EdgePlayState | undefined;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

function set(s: EdgePlayState) {
  state = s;
  emit();
}

function setRunning(r: Running | null) {
  if (!state) return;
  state = { ...state, running: r };
  emit();
}

function refresh() {
  if (hub.status !== "online") return;
  hub.request<EdgePlayState>(EDGEPLAY_ID, "state", undefined, 25_000).then(set, () => {});
}

function start() {
  if (started) return;
  started = true;
  hub.on<EdgePlayState>(EDGEPLAY_ID, "changed", set);
  hub.on<Running | null>(EDGEPLAY_ID, "running", setRunning);
  hub.onStatus(() => {
    if (hub.status === "online") refresh();
    else {
      state = undefined;
      emit();
    }
  });
  refresh();
}

/** The library (undefined until the hub answers, or while it is offline). */
export function useEdgePlay(): EdgePlayState | undefined {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    start();
    const cb = () => bump(undefined);
    listeners.add(cb);
    cb();
    return () => void listeners.delete(cb);
  }, []);
  return state;
}

/** The game running now (whoever started it: the poll is the truth), or null. */
export const useRunning = (): Running | null => useEdgePlay()?.running ?? null;

/**
 * `act(action, payload)`: sends an action to the hub; a state in the answer replaces ours. An error becomes a toast
 * and the promise resolves to undefined (callers never have to catch). A hook because the toast comes from the shell.
 */
export function useAct() {
  const { toast } = useNav();
  return function act<T = unknown>(action: string, payload?: unknown): Promise<T | undefined> {
    return hub.request<T>(EDGEPLAY_ID, action, payload, 25_000).then(
      (res) => {
        const s = res as unknown as Partial<EdgePlayState> | null;
        if (s && typeof s === "object" && Array.isArray(s.games)) set(s as EdgePlayState);
        return res;
      },
      (err: Error) => {
        toast(err.message, "error");
        return undefined;
      },
    );
  };
}

/** The game of the session in progress, if it is still in the library. */
export const runningGame = (s: EdgePlayState | undefined): GameView | undefined =>
  s?.running ? s.games.find((g) => g.id === s.running!.id) : undefined;

/** Line on the Edges tile: the game being played and its clock (live), else the last one played, else nothing. */
export function useEdgePlayGlance(): ModuleGlance {
  const s = useEdgePlay();
  const now = useNow(1000).getTime();
  const game = runningGame(s);
  if (s?.running && game) return { text: `${game.name} · ${formatClock(now - s.running.since)}`, live: true };
  let last: GameView | undefined;
  for (const g of s?.games ?? []) if (!g.hidden && g.lastPlayed && (!last || g.lastPlayed > last.lastPlayed!)) last = g;
  return last?.name ?? null;
}

/** The hub's Lite mode (hubs before 0.13 have no useLite: treated as off). */
export const useLite: () => boolean = typeof hooks.useLite === "function" ? hooks.useLite : () => false;

/** " ep-calm" in Lite mode or with animations off (no blur, nothing that loops): the root of each screen and the island carry it. */
export const useCalm = () => calmClass(useLite(), useEdgePlay()?.animations);

/** " ep-keys" when the buttons are drawn as console keys (Settings › Display): the root of each screen carries it. */
export const useKeys = (): "" | " ep-keys" => (useEdgePlay()?.consoleKeys ? " ep-keys" : "");
