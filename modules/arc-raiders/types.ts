// Contract between the PC side (hub.ts) and the Edge side (store.ts) of the ARC Raiders Edge.

export const ARC_ID = "arc-raiders";

/** Schedules MetaForge knows (map conditions follow each region's peak hours since game update 1.42). */
export const ARC_REGIONS = ["europe", "north-america", "brazil", "east-asia", "oceania"] as const;
export type ArcRegion = (typeof ARC_REGIONS)[number];

/** One map condition for one hour. */
export interface ArcEvent {
  name: string;
  map: string;
  /** Picture served by the hub: /m/arc-raiders/icon/<file>, or null. */
  icon: string | null;
  start: number;
  end: number;
}

export interface ArcState {
  region: ArcRegion;
  /** "map:<map>" and "event:<name>": a matching event starts with a reminder. */
  favorites: string[];
  /** From the hour in progress to about a day ahead, sorted by start. */
  events: ArcEvent[];
  /** Every map and condition seen in the schedule, sorted (for the favorites). */
  maps: string[];
  names: string[];
  /** When the schedule was last downloaded (ms), null before the first one. */
  fetchedAt: number | null;
  /** Last download failed: the message (the cached schedule is still served). */
  error: string | null;
}

export const favMap = (map: string) => `map:${map}`;
export const favEvent = (name: string) => `event:${name}`;
export const isFavorite = (favorites: string[], e: { name: string; map: string }) =>
  favorites.includes(favMap(e.map)) || favorites.includes(favEvent(e.name));
