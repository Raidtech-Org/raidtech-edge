/**
 * The Edge Islands' shared state: what each Edge describes (filled by probes, see Host.tsx), the user's island
 * settings (from the hub, shared by every screen) and the recent notifications shown in the control panel.
 */
import { useEffect, useReducer } from "preact/hooks";
import { DEFAULT_ISLAND_SETTINGS, UI_ID, cleanIslandSettings, type IslandSettings, type UiSettings } from "@raidtech/protocol";
import { hub } from "../hub.ts";
import type { IslandLeading, IslandSpec } from "../modules/types.ts";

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

export { islandRank, islandsFor } from "./rank.ts";
