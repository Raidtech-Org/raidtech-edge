// Edge side: the schedule shared by the view, the island, the alert dot and the Edges tile
// (one subscription and one request, whatever the number of components).
import { useEffect, useReducer } from "preact/hooks";
import * as hooks from "../../apps/widget/src/hooks.ts";
import { useNow } from "../../apps/widget/src/hooks.ts";
import { hub } from "../../apps/widget/src/hub.ts";
import { locale, tr } from "../../apps/widget/src/i18n.ts";
import { ARC_ID, PLAYER, isFavorite, type ArcEvent, type ArcRaid, type ArcState } from "./types.ts";

/** A favorite event shows its reminder from this long before it starts… */
export const REMIND_MS = 5 * 60_000;
/** …until this long after. */
export const STARTED_MS = 2 * 60_000;

let state: ArcState | undefined;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

function set(s: ArcState) {
  state = s;
  emit();
}

function refresh() {
  if (hub.status !== "online") return;
  hub.request<ArcState>(ARC_ID, "state").then(set, () => {});
  hub.request<ArcRaid>(ARC_ID, "raid").then(setRaid, () => {});
}

/** Live raid data: its own listeners, it changes several times a second. */
let raid: ArcRaid | undefined;
const raidListeners = new Set<() => void>();
function setRaid(r: ArcRaid | undefined) {
  // Match over or game gone: close what a tap left open (the hub already let go if the link dropped).
  if (latched.size && !inRaid(r)) {
    if (r?.link === "open") releaseLatched();
    else latched.clear();
  }
  // A match starts (seen while connected, not on the first state after a reload): the Edge may show itself.
  if (raid?.link === "open" && raid.stats.inMatch !== 1 && inRaid(r)) matchStarted = true;
  trackAmmo(raid, r);
  if (!inRaid(r)) since = 0;
  else if (!since) since = Date.now();
  raid = r;
  raidListeners.forEach((cb) => cb());
}

/** When the match in progress was first seen (0: not in a match). Seen, not started: after a reload it counts from the reload. */
let since = 0;
export const raidSince = () => since;

/** Set when a match starts, cleared by whoever shows the raid (the island opening the Edge, or the Edge itself). */
let matchStarted = false;
export function takeMatchStart() {
  const was = matchStarted;
  matchStarted = false;
  return was;
}

/**
 * The game sends no magazine size: the fullest the magazine was since the last reload or weapon change stands in
 * for it. A rise is a reload or another weapon; a drop of more than 5 rounds at once (more than a burst), another weapon too.
 */
let magazine = 0;
function trackAmmo(before: ArcRaid | undefined, after: ArcRaid | undefined) {
  const a = after?.stats.ammo;
  const b = before?.stats.ammo;
  if (a === undefined) magazine = 0;
  else if (b === undefined || a > b || b - a > 5) magazine = a;
}
/** "empty" at 0 rounds, "low" at a quarter of the magazine or less (magazines of 4 rounds and more). */
export function ammoLevel(r: ArcRaid | undefined): "ok" | "low" | "empty" {
  const a = r?.stats.ammo;
  if (a === undefined) return "ok";
  if (a === 0) return "empty";
  return magazine >= 4 && a <= Math.max(1, Math.round(magazine / 4)) ? "low" : "ok";
}

export function useRaid() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    start();
    const cb = () => bump(undefined);
    raidListeners.add(cb);
    cb();
    return () => void raidListeners.delete(cb);
  }, []);
  return raid;
}

export const inRaid = (r: ArcRaid | undefined) => r?.link === "open" && r.stats.inMatch === 1;
export const isDown = (r: ArcRaid | undefined) =>
  inRaid(r) && (r!.stats.playerStatus === PLAYER.downed || r!.stats.playerStatus === PLAYER.crawling);

export const raidAction = (action: string, phase: "press" | "down" | "up") =>
  hub.request(ARC_ID, "raid-action", { action, phase }, 3000);

/** Voice keys left open by a tap (party-talk, proximity-talk): open until the next tap or the end of the match. */
const latched = new Set<string>();
export const isLatched = (action: string) => latched.has(action);
export function setLatched(action: string, on: boolean) {
  if (on) latched.add(action);
  else latched.delete(action);
  raidListeners.forEach((cb) => cb());
}
function releaseLatched() {
  for (const action of latched) raidAction(action, "up").catch(() => {});
  latched.clear();
}
export const raidEmote = (index: number) => hub.request(ARC_ID, "raid-emote", { index }, 3000);
export const raidDial = (delta: number) => hub.request(ARC_ID, "raid-dial", { delta }, 3000);
/** The camera is in hand (in a match or not). */
export const inCamera = (r: ArcRaid | undefined) => r?.link === "open" && r.stats.cameraActive === 1;

function start() {
  if (started) return;
  started = true;
  hub.on<ArcState>(ARC_ID, "state", set);
  hub.on<ArcRaid>(ARC_ID, "raid", setRaid);
  hub.onStatus(() => {
    if (hub.status === "online") refresh();
    else {
      state = undefined;
      emit();
      setRaid(undefined);
    }
  });
  refresh();
}

export function useArc() {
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

/** The hub's Lite mode (hubs before 0.13 have no useLite: treated as off). */
export const useLite: () => boolean = typeof hooks.useLite === "function" ? hooks.useLite : () => false;

/** " ar-calm" when the player turned the animations off or the hub's Lite mode is on (the root of each page and the island carry it). */
export const calmClass = (s: ArcState | undefined, lite: boolean) => (lite || s?.raid.animations === false ? " ar-calm" : "");

export const arcRequest = (action: string, payload?: unknown) =>
  hub.request<ArcState>(ARC_ID, action, payload, 25_000).then((s) => {
    set(s);
    return s;
  });

/** Reminders closed by hand (until the page reloads). */
const dismissed = new Set<string>();
export const eventKey = (e: ArcEvent) => `${e.mapId}|${e.name}|${e.start}`;
export function dismiss(e: ArcEvent) {
  dismissed.add(eventKey(e));
  emit();
}

/** The favorite event about to start (or just started), if any: the soonest one. */
export function reminderOf(s: ArcState | undefined, now: number): ArcEvent | undefined {
  if (!s?.favorites.length) return undefined;
  return s.events.find(
    (e) => isFavorite(s.favorites, e) && now >= e.start - REMIND_MS && now < e.start + STARTED_MS && !dismissed.has(eventKey(e)),
  );
}

export function useReminder() {
  const s = useArc();
  const now = useNow(1000).getTime();
  return { reminder: reminderOf(s, now), now };
}

export const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

/** "12 min", "1 h 05", "45 s". */
export function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** "3:07" for the island's countdown. */
export const countdown = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const REGION_NAMES: Record<string, () => string> = {
  europe: () => tr("Europe", "Europe"),
  "north-america": () => tr("North America", "Amérique du Nord"),
  brazil: () => tr("Brazil", "Brésil"),
  "east-asia": () => tr("East Asia", "Asie de l'Est"),
  oceania: () => tr("Oceania", "Océanie"),
};

/** Line on the Edges tile: the raid (live), else a favorite in progress (live), else the next one, else what is on now. */
export function useArcGlance() {
  const s = useArc();
  const r = useRaid();
  const now = useNow(30_000).getTime();
  if (isDown(r)) return { text: tr("Downed!", "À terre !"), live: true };
  if (inRaid(r)) {
    const { health, shield } = r!.stats;
    return { text: tr(`In a raid · ${health ?? "–"} HP · ${shield ?? "–"} shield`, `En raid · ${health ?? "–"} PV · ${shield ?? "–"} bouclier`), live: true };
  }
  if (!s) return null;
  if (!s.events.length) return s.error ? tr("Schedule unavailable", "Planning indisponible") : null;
  const favs = s.events.filter((e) => isFavorite(s.favorites, e));
  const live = favs.find((e) => e.start <= now && e.end > now);
  if (live) return { text: tr(`${live.label} · ${live.map} · ${span(live.end - now)} left`, `${live.label} · ${live.map} · encore ${span(live.end - now)}`), live: true };
  const next = favs.find((e) => e.start > now);
  if (next) return tr(`${next.label} · ${next.map} in ${span(next.start - now)}`, `${next.label} · ${next.map} dans ${span(next.start - now)}`);
  const on = s.events.filter((e) => e.start <= now && e.end > now).length;
  return on === 1 ? tr("1 condition on now", "1 condition en cours") : tr(`${on} conditions on now`, `${on} conditions en cours`);
}

/** Red dot while downed in a raid, or while a favorite is about to start. */
export function useArcAlert() {
  const r = useRaid();
  const { reminder } = useReminder();
  return isDown(r) || !!reminder;
}
