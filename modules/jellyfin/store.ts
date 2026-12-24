// Edge side: what plays and the account, shared by the view, the island and the Edges tile (one subscription, whatever
// the number of components), and the home page's rows.
import { useEffect, useReducer } from "preact/hooks";
import { hub } from "../../apps/widget/src/hub.ts";
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { tr } from "../../apps/widget/src/i18n.ts";
import type { ModuleGlance } from "../../apps/widget/src/modules/types.ts";
import { positionAt } from "./map.ts";
import { HERE, JF_ID, type JfCan, type JfHome, type JfItem, type JfNow, type JfPlayer, type JfPlayMode, type JfSegmentKind, type JfState } from "./types.ts";

let state: JfState | undefined;
let home: JfHome | undefined;
let homeError: string | undefined;
let homeAsked = 0;
let started = false;
const listeners = new Set<() => void>();
export const emit = () => listeners.forEach((cb) => cb());

function set(s: JfState) {
  // Another account or server: its home page, not the last one's.
  if (state && (state.setup !== s.setup || state.server?.url !== s.server?.url)) {
    home = undefined;
    homeAsked = 0;
  }
  // Something played here is over: what is started, what is next have changed.
  if (state?.here?.key !== s.here?.key) homeAsked = 0;
  state = s;
  here?.follow(s);
  emit();
}

// ---- Playing on this screen (player.ts, set by the Edge itself) ----

/** This page, among those connected to the hub: kept when it reloads. */
export const CLIENT_ID = (() => {
  const make = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
  try {
    const kept = sessionStorage.getItem("jf-client") ?? make();
    sessionStorage.setItem("jf-client", kept);
    return kept;
  } catch {
    return make();
  }
})();
interface Here {
  follow(s: JfState | undefined): void;
  live(): JfNow | undefined;
  command(name: string, value?: number | boolean): void;
  can(): JfCan;
}
let here: Here | undefined;
let hereError: string | undefined;
export const setHere = (h: Here) => void (here = h);
export function setHereError(text: string | undefined) {
  if (hereError === text) return;
  hereError = text;
  emit();
}
/** Why this screen stopped playing, to show. */
export const useHereError = () => {
  useStore();
  return hereError;
};
export const hereRequest = (payload: unknown) => jfRequest("here", payload, 60_000).then(set, (e: Error) => setHereError(e.message));

export const jfRequest = <T = JfState>(action: string, payload?: unknown, timeoutMs = 25_000) => hub.request<T>(JF_ID, action, payload, timeoutMs);

/** An action that answers with the state. */
export const jfAct = (action: string, payload?: unknown) =>
  jfRequest(action, payload, 45_000).then((s) => {
    set(s);
    return s;
  });

function refresh() {
  if (hub.status === "online") jfRequest("state").then(set, () => {});
}

function start() {
  if (started) return;
  started = true;
  hub.on<JfState>(JF_ID, "state", set);
  hub.onStatus(() => {
    if (hub.status === "online") return refresh();
    state = undefined;
    here?.follow(undefined);
    emit();
  });
  refresh();
}

function useStore() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    start();
    const cb = () => bump(undefined);
    listeners.add(cb);
    cb();
    return () => void listeners.delete(cb);
  }, []);
}

/** Undefined until the hub answers, or while it is offline. */
export function useJellyfin(): JfState | undefined {
  useStore();
  return state;
}

/** This screen, as a player like the others. */
export const hereOf = (s: JfState): JfPlayer => ({
  id: HERE,
  deviceId: HERE,
  device: tr("This screen", "Cet écran"),
  client: "EdgeFin",
  commands: ["Mute", "Unmute", "SetVolume"],
  now: s.here?.client === CLIENT_ID ? here?.live() : undefined,
});
export const targetOf = (s: JfState | undefined): JfPlayer | undefined => (s?.target === HERE ? hereOf(s) : s?.players.find((p) => p.deviceId === s.target));

/** Asks for the home page's rows when they are older than `maxAge`. */
export function loadHome(maxAge = 60_000) {
  if (state?.setup !== "ok" || Date.now() - homeAsked < maxAge) return;
  homeAsked = Date.now();
  jfRequest<JfHome>("home").then(
    (h) => {
      home = h;
      homeError = undefined;
      emit();
    },
    (e: Error) => {
      homeError = e.message;
      homeAsked = 0;
      emit();
    },
  );
}
export function useHome(): { home: JfHome | undefined; error: string | undefined } {
  useStore();
  return { home, error: homeError };
}

export const command = async (name: string, value?: number | boolean, player: string | undefined = state?.target) => {
  if (player === HERE) here?.command(name, value);
  else await jfRequest<null>("command", { name, value, player });
};
export const play = (item: Pick<JfItem, "id">, mode: JfPlayMode) => jfRequest<{ player: string }>("play", { id: item.id, mode, client: CLIENT_ID, can: here?.can() }, 60_000);
export const mark = (item: Pick<JfItem, "id">, what: "played" | "favorite", value: boolean) =>
  jfRequest<null>("mark", { id: item.id, what, value }).then(() => {
    homeAsked = 0;
  });

/** Absolute address of a picture the hub serves. */
export const pic = (path: string | undefined) => (path ? HUB_HTTP + path : undefined);

/** 5 025 000 → "1:23:45", 83 000 → "1:23". */
export function clock(v: number): string {
  const s = Math.max(0, Math.floor(v / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** Re-renders with the time while something runs. */
export function useClock(on: boolean, every = 500): number {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => bump(undefined), every);
    return () => clearInterval(t);
  }, [on, every]);
  return Date.now();
}
export const livePosition = (n: JfNow, now: number) => positionAt(n, now);

export const skipLabel = (kind: JfSegmentKind) => {
  switch (kind) {
    case "intro":
      return tr("Skip intro", "Passer le générique");
    case "outro":
      return tr("Skip credits", "Passer le générique de fin");
    case "recap":
      return tr("Skip recap", "Passer le résumé");
    case "preview":
      return tr("Skip preview", "Passer l'aperçu");
    case "commercial":
      return tr("Skip ads", "Passer la pub");
  }
};

/** Line on the Edges tile: what plays on the chosen player. */
export function useJfGlance(): ModuleGlance {
  const s = useJellyfin();
  if (!s) return null;
  if (s.setup !== "ok") return tr("Connect your server", "Connecte ton serveur");
  const p = targetOf(s);
  if (!p?.now) return null;
  return p.now.paused ? tr(`${p.now.title} · paused`, `${p.now.title} · en pause`) : p.now.title;
}
