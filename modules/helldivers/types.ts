// What DiverLink's hub part sends to the Edge (the hub keeps the war, the Edge only draws it).

export const HD_ID = "helldivers";

/** The game's factions (planet owners, enemies): 1 Super Earth, 2 Terminids, 3 Automatons, 4 Illuminate. */
export type Faction = 1 | 2 | 3 | 4;

/** One objective of the Major Order, already worded by the hub in the hub's language. */
export interface HdTask {
  /** The game's task type (3 eradicate, 11 liberate, 12 defend, 13 hold…). */
  type: number;
  label: string;
  /** Planet it is about, if any (for the planet's card and name). */
  planet?: number;
  /** A count to reach (kills, missions): progress / goal. */
  goal?: number;
  progress: number;
  done: boolean;
}

export interface HdOrder {
  id: number;
  /** "Major Order", in the game's words and language. */
  title: string;
  /** The order's text, its <i=…> marks kept for the Edge to show as emphasis. */
  brief: string;
  tasks: HdTask[];
  /** Ends at (ms, local clock). */
  endsAt: number;
  /** Medals promised. */
  medals?: number;
}

/** A planet where the war is fought now: a liberation (taking it back) or a defense (holding it before a deadline). */
export interface HdFront {
  index: number;
  name: string;
  sector: string;
  kind: "liberation" | "defense";
  /** Who we fight there. */
  enemy: Faction;
  /** How far along: 0 nothing done, 1 liberated / defended. */
  progress: number;
  /** Change per hour of `progress` from the enemy's side (liberations regenerate), as a fraction. */
  regen: number;
  players: number;
  /** Defense: lost at this time (ms) unless done. */
  endsAt?: number;
  /** Part of the Major Order. */
  inOrder: boolean;
}

export interface HdDispatch {
  id: number;
  /** Published at (ms, local clock). */
  at: number;
  /** The dispatch, <i=…> marks kept. */
  text: string;
}

/** Something that just happened, for the island. Ids never come back, so the Edge can tell new from seen. */
export interface HdAlert {
  id: string;
  at: number;
  kind: "order" | "defense" | "held" | "lost" | "liberated";
  /** The order's title, or the planet's name. */
  title: string;
  planet?: number;
  enemy?: Faction;
}

export interface HdSettings {
  /** Island pop-up for a new Major Order. */
  order: boolean;
  /** For a defense starting. */
  defense: boolean;
  /** For a planet liberated, held or lost. */
  results: boolean;
  /** …only about the planets of the Major Order. */
  onlyOrder: boolean;
}

export interface HdState {
  /** Where the war came from: the game's own servers, or the community mirror when they failed. */
  source: "arrowhead" | "community" | null;
  /** Last successful download (ms). */
  fetchedAt: number;
  /** Why the last download failed (the war shown is then the last one kept). */
  error?: string;
  /** Helldivers in a mission now, everywhere. */
  players: number;
  order: HdOrder | null;
  fronts: HdFront[];
  news: HdDispatch[];
  alerts: HdAlert[];
  settings: HdSettings;
}

export const FACTIONS: Faction[] = [1, 2, 3, 4];
