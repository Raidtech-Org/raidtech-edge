// Edge side of FlareSync: the hub's state (one subscription for the page and the island), the end-of-match signal
// taken from RaiderFlare's raid events, the island's pop-up queue, and small formatting helpers for the pages.
import { useEffect, useReducer } from "preact/hooks";
import * as hooks from "../../apps/widget/src/hooks.ts";
import { HUB_HTTP, hub } from "../../apps/widget/src/hub.ts";
import { getLang, locale, tr } from "../../apps/widget/src/i18n.ts";
// Only constants and types from RaiderFlare: its store keeps its own state and must not be bundled a second time.
import { ARC_ID, type ArcRaid } from "../arc-raiders/types.ts";
import { FLARE_ID, type FlarePopup, type FlareState, type Text } from "./types.ts";

// ---------- state ----------

let state: FlareState | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

function set(s: FlareState | null | undefined) {
  if (!s || typeof s !== "object") return;
  state = s;
  takePopups(s);
  emit();
}

/** Asks the hub for the state (the hub also refreshes by itself when the data is older than 2 minutes). */
export function loadFlare() {
  if (hub.status !== "online") return;
  hub.request<FlareState>(FLARE_ID, "state").then(set, () => {});
}

/** Sends an action to FlareSync's hub side; a returned state is applied at once. Rejects with the hub's message. */
export function flareRequest(action: "state" | "refresh" | "match-ended" | "open-keys", payload?: unknown) {
  return hub.request<FlareState | null>(FLARE_ID, action, payload, 60_000).then((s) => {
    if (s && typeof s === "object" && "setup" in s) set(s);
    return s;
  });
}

export function useFlare() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const cb = () => bump(undefined);
    listeners.add(cb);
    cb();
    return () => void listeners.delete(cb);
  }, []);
  return state;
}

// ---------- end of a match (RaiderFlare's raid events, whether the tab is shown or not) ----------

const playing = (r: ArcRaid | undefined) => r?.link === "open" && r.stats.inMatch === 1;
let inMatch = false;

function onRaid(r: ArcRaid | undefined) {
  const now = playing(r);
  // In a match, then anything else (back in the menus, game closed): ask once for the new round.
  if (inMatch && !now) flareRequest("match-ended").catch(() => {});
  inMatch = now;
}

// ---------- pop-ups for the island ----------

/** How long each pop-up shows. */
export const POPUP_MS = 6000;
/** A state fetched longer ago than this (the Edge reloaded since): its pop-ups are old news. */
const FRESH_MS = 2 * 60_000;
/** At most this many pop-ups in a row from one refresh. */
const MAX_QUEUE = 4;

const seen = new Set<string>();
let queue: FlarePopup[] = [];
let shown: FlarePopup | undefined;
let timer: number | undefined;

function takePopups(s: FlareState) {
  const fresh = !!s.fetchedAt && Date.now() - s.fetchedAt < FRESH_MS;
  for (const p of s.popups ?? []) {
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    if (fresh) queue.push(p);
  }
  queue = queue.slice(-MAX_QUEUE);
  pump();
}

function pump() {
  if (shown || !queue.length) return;
  shown = queue.pop(); // newest first
  timer = window.setTimeout(() => {
    shown = undefined;
    timer = undefined;
    emit();
    pump();
  }, POPUP_MS);
  emit();
}

/** The pop-up to show now, if any. */
export const currentPopup = () => shown;

/** Closes the pop-up shown (the next one, if any, follows). */
export function dropPopup() {
  if (timer !== undefined) window.clearTimeout(timer);
  shown = undefined;
  timer = undefined;
  emit();
  pump();
}

// ---------- start (view.js load) ----------

let started = false;
export function startFlare() {
  if (started) return;
  started = true;
  hub.on<FlareState>(FLARE_ID, "state", set);
  hub.on<ArcRaid>(ARC_ID, "raid", onRaid);
  hub.onStatus(() => {
    if (hub.status === "online") loadFlare();
    else {
      inMatch = false; // no end of match from a lost connection
      state = undefined;
      emit();
    }
  });
  loadFlare();
}

// ---------- helpers for the pages ----------

/** The hub's Lite mode (hubs before 0.13 have no useLite: treated as off). */
export const useLite: () => boolean = typeof hooks.useLite === "function" ? hooks.useLite : () => false;

/** A text of the API in the Edge's language. */
export const txt = (t: Text | undefined) => (!t ? "" : getLang() === "fr" ? t.fr || t.en : t.en);

/** URL of an item picture served by the hub (`/m/flaresync/img/<id>`), or undefined. */
export const imgSrc = (img: string | undefined) => (img ? HUB_HTTP + img : undefined);

export const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

/** "4 min", "2 h", "3 d" (no "ago"); null under a minute. */
export function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return null;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h`;
  return tr(`${Math.floor(h / 24)} d`, `${Math.floor(h / 24)} j`);
}

/** "fetched 4 min ago" / "récupéré il y a 4 min": our own fetch time, when ArcTracker gives no sync time. */
export function fetchedLabel(fetchedAt: number, now: number) {
  const a = ago(now - fetchedAt);
  return a ? tr(`fetched ${a} ago`, `récupéré il y a ${a}`) : tr("fetched just now", "récupéré à l'instant");
}

/** "synced 4 min ago" / "synchronisé il y a 4 min": when ArcTracker last synced the account from the game. */
export function syncedLabel(syncedAt: number, now: number) {
  const a = ago(now - syncedAt);
  return a ? tr(`synced ${a} ago`, `synchronisé il y a ${a}`) : tr("synced just now", "synchronisé à l'instant");
}

/** 12 345 / 12,345 */
export const num = (n: number) => Math.round(n).toLocaleString(locale());

const MAPS: Record<string, Text> = {
  "dam-battleground": { en: "Dam Battlegrounds", fr: "Champ de bataille du Barrage" },
  spaceport: { en: "Spaceport", fr: "Port spatial" },
  "buried-city": { en: "Buried City", fr: "Ville enfouie" },
  "blue-gate": { en: "Blue Gate", fr: "Portail bleu" },
  "stella-montis": { en: "Stella Montis", fr: "Stella Montis" },
};
const MAP_ALIASES: Record<string, string> = {
  dam: "dam-battleground",
  "dam-battlegrounds": "dam-battleground",
  "the-dam": "dam-battleground",
  "the-spaceport": "spaceport",
  "the-buried-city": "buried-city",
  "the-blue-gate": "blue-gate",
};

/**
 * A map as the API names it (`stella_montis`, `the-spaceport`, "The Blue Gate"…) in the Edge's language. A map we
 * don't know: the API's own display name (`label`) if it gave one, else the slug made readable.
 */
export function mapName(slug: string | undefined, label?: string): string {
  if (!slug) return label ?? "";
  const key = slug.trim().toLowerCase().replace(/[\s_]+/g, "-");
  const known = MAPS[key] ?? MAPS[MAP_ALIASES[key] ?? ""];
  if (known) return txt(known);
  if (label) return label;
  // Unknown map: "new_map" → "New Map".
  return slug
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}
