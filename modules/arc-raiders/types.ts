// Contract between the PC side (hub.ts) and the Edge side (store.ts) of the ARC Raiders Edge.

export const ARC_ID = "arc-raiders";

/** Schedules both sources know (map conditions follow each region's peak hours since game update 1.42). */
export const ARC_REGIONS = ["europe", "north-america", "brazil", "east-asia", "oceania"] as const;
export type ArcRegion = (typeof ARC_REGIONS)[number];

/** Where the schedule shown comes from: ARC Tracker first, MetaForge when it fails or has nothing. */
export type ArcSource = "arctracker" | "metaforge";

/** One map condition for one hour. Names are already in the interface's language. */
export interface ArcEvent {
  /** The condition's English name: its id (same in both sources), e.g. "Matriarch". */
  name: string;
  /** Shown name, e.g. "Matriarche". */
  label: string;
  /** Map id, e.g. "dam-battleground". */
  mapId: string;
  /** Shown map name. */
  map: string;
  category: "major" | "minor" | null;
  /** Picture served by the hub: /m/arc-raiders/icon/<file>, or null. */
  icon: string | null;
  start: number;
  end: number;
}

export interface ArcChoice {
  id: string;
  label: string;
}

export interface ArcState {
  region: ArcRegion;
  /** "map:<map id>" and "event:<English name>": a matching event starts with a reminder. */
  favorites: string[];
  /** From the hour in progress to about a day ahead, sorted by start. */
  events: ArcEvent[];
  /** Every map and condition known, sorted by shown name (for the favorites). */
  maps: ArcChoice[];
  names: ArcChoice[];
  source: ArcSource | null;
  /** When the schedule was last downloaded (ms), null before the first one. */
  fetchedAt: number | null;
  /** Last download failed with both sources: the message (the cached schedule is still served). */
  error: string | null;
}

export const favMap = (mapId: string) => `map:${mapId}`;
export const favEvent = (name: string) => `event:${name}`;
export const isFavorite = (favorites: string[], e: { name: string; mapId: string }) =>
  favorites.includes(favMap(e.mapId)) || favorites.includes(favEvent(e.name));
