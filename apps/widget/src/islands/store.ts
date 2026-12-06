/**
 * The Edge Islands' shared state: what each Edge describes (filled by probes, see Host.tsx), the user's island
 * settings (from the hub, shared by every screen) and the recent notifications shown in the control panel.
 */
import { useEffect, useReducer } from "preact/hooks";
import { DEFAULT_ISLAND_SETTINGS, UI_ID, cleanIslandSettings, type IslandSettings, type UiSettings } from "@raidtech/protocol";
import { hub } from "../hub.ts";
import type { IslandLeading, IslandPriority, IslandSpec } from "../modules/types.ts";

/** One live island: who gives it and how to open them. */
export interface IslandEntry {
  /** Edge or add-on id. */
  source: string;
  /** The Edge's name (the add-on's tab label): the dot's label when the island has no title. */
  name: string;
  /** Module opened by a tap (the parent for an add-on). */
  module: string;
  /** Position of the source in the user's order (ties between equal priorities). */
  order: number;
  /** The Edge's brand color (the parent's for an add-on): its time bar and its dot's glow. */
  color?: string;
  spec: IslandSpec;
  open(): void;
}

/** A notification that went by, for the control panel's recent list. */
export interface RecentIsland {
  id: string;
  source: string;
  title: string;
  subtitle?: string;
  leading?: IslandLeading;
  at: number;
  open(): void;
}

const MAX_RECENT = 20;

const entries = new Map<string, IslandEntry>();
let settings: IslandSettings = DEFAULT_ISLAND_SETTINGS;
let recent: RecentIsland[] = [];
/** "source:key" swiped away without onDismiss: hidden until the key changes. */
const snoozed = new Set<string>();
const listeners = new Set<() => void>();
let queued = false;
/** Several probes publish in one render pass: one notification for all of them. */
const notify = () => {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    listeners.forEach((fn) => fn());
  });
};

export function publishIsland(source: string, entry: IslandEntry | null) {
  if (entry) {
    entries.set(source, entry);
    if (entry.spec.notify) remember(entry);
  } else if (!entries.delete(source)) return;
  // A snoozed key that is gone can show again later.
  for (const k of snoozed) if (k.startsWith(`${source}:`) && entries.get(source)?.spec.key !== k.slice(source.length + 1)) snoozed.delete(k);
  notify();
}

function remember(e: IslandEntry) {
  const id = `${e.source}:${e.spec.key}`;
  if (recent.some((r) => r.id === id)) return;
  recent = [{ id, source: e.source, title: e.spec.title ?? "", subtitle: e.spec.subtitle, leading: e.spec.leading, at: Date.now(), open: e.open }, ...recent].slice(0, MAX_RECENT);
}

export const islandEntries = () => [...entries.values()];
export const islandSettings = () => settings;
export const recentIslands = () => recent;
export const isSnoozed = (e: IslandEntry) => snoozed.has(`${e.source}:${e.spec.key}`);

/** Swiped away: the Edge drops it, or it hides until its key changes. */
export function dismissIsland(e: IslandEntry) {
  if (e.spec.onDismiss) e.spec.onDismiss();
  else snoozed.add(`${e.source}:${e.spec.key}`);
  notify();
}

export function clearRecentIslands() {
  recent = [];
  notify();
}

/** Re-renders on any island, settings or recent-list change. */
export function useIslandStore() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump as () => void);
    return () => void listeners.delete(bump as () => void);
  }, []);
  return { entries: islandEntries(), settings, recent };
}

/** Changes the island settings here at once; the hub saves them and tells every screen. */
export function saveIslandSettings(patch: Partial<IslandSettings>): Promise<unknown> {
  settings = cleanIslandSettings({ ...settings, ...patch });
  notify();
  return hub.request<UiSettings>(UI_ID, "set-settings", { islands: settings }, 10_000);
}

/** Follows the island settings saved by the hub. Call once. */
export function syncIslandSettings() {
  const apply = (s?: UiSettings) => {
    if (!s) return;
    settings = cleanIslandSettings(s.islands);
    notify();
  };
  hub.on<UiSettings>(UI_ID, "settings", apply);
  let was = hub.status;
  hub.onStatus(() => {
    if (hub.status === "online" && was !== "online") hub.request<UiSettings>(UI_ID, "settings").then(apply, () => {});
    was = hub.status;
  });
}

const RANK: Record<IslandPriority, number> = { call: 0, alert: 1, live: 2, info: 3 };

/** Edges whose island matters most after an incoming call (EdgeCord). */
const FIRST = new Set(["discord"]);

/**
 * How much an island matters when the row is short of room (fit.ts): an incoming call; then a notification, for the
 * few seconds it lasts, so it shows whole (EdgeCord's first); then EdgeCord's call; then the rest. A dot tapped comes
 * before all of them.
 */
export function islandRank(e: IslandEntry, front?: string) {
  const told = e.spec.notify || e.spec.priority === "alert";
  const edgecord = FIRST.has(e.module);
  const base = e.spec.priority === "call" ? 6 : told ? (edgecord ? 5.5 : 5) : edgecord ? 4 : 1;
  return base + (e.source === front ? 10 : 0);
}
/**
 * The islands for this screen (Raidtech Edge Hub 0.16.8+): the active view's own island is left out, muted Edges
 * too; while a game runs with "quiet while playing" only calls, alerts and the game's islands stay. A notification
 * takes its Edge's place while it lasts (a message instead of the call, a FlareSync pop-up instead of RaiderFlare's
 * raid). `slot`: where each one is drawn, the same for an Edge whatever it shows, so a notification morphs in place.
 */
export function islandsFor(list: IslandEntry[], s: IslandSettings, active: string) {
  if (!s.enabled) return [];
  const playing = list.some((e) => e.spec.game);
  let kept = list.filter(
    (e) =>
      e.module !== active &&
      !s.muted.includes(e.source) &&
      !isSnoozed(e) &&
      !(s.quietInGame && playing && !e.spec.game && RANK[e.spec.priority] > RANK.alert),
  );
  const told = new Set(kept.filter((e) => e.spec.notify).map((e) => e.module));
  kept = kept.filter((e) => e.spec.notify || e.spec.priority === "call" || !told.has(e.module));
  kept.sort((a, b) => (RANK[a.spec.priority] ?? 3) - (RANK[b.spec.priority] ?? 3) || a.order - b.order);
  return kept.map((e) => ({ e, slot: kept.filter((x) => x.module === e.module).length > 1 ? e.source : e.module }));
}
