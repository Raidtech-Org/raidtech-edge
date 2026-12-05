// Contract between the PC side (hub.ts) and the Edge side (store.ts) of the ARC Raiders Edge.

export const ARC_ID = "arc-raiders";

/** Schedules every source knows (map conditions follow each region's peak hours since game update 1.42). */
export const ARC_REGIONS = ["europe", "north-america", "brazil", "east-asia", "oceania"] as const;
export type ArcRegion = (typeof ARC_REGIONS)[number];

/** Where the schedule shown comes from: Embark first, then MetaForge. */
export type ArcSource = "embark" | "metaforge";

/** PlayerStatus codes of the game. */
export const PLAYER = { unknown: 0, alive: 1, downed: 2, crawling: 3, dead: 4, defeated: 5 } as const;
/** VoiceState codes of the game. */
export const VOICE = { unknown: 0, notInChannel: 1, muted: 2, silent: 3, talking: 4, blocked: 5, inputFailure: 6, outputFailure: 7 } as const;

/**
 * Live data from the game (its Stream Deck pipe). `link`: "open" while connected, "busy" while another app
 * (Stream Deck plugin, RaidMate…) holds the game's only connection, "closed" when the game is not running.
 * Stats are absent until the game sent them.
 */
export interface ArcRaid {
  link: "open" | "busy" | "closed";
  stats: Partial<{
    /** 0–100; while downed, what is left before bleeding out. */
    health: number;
    shield: number;
    /** 0 off, 1 on. */
    flashlight: number;
    stamina: number;
    /** % of carry capacity, 255 = 255 or more. */
    encumbrance: number;
    /** Heading: degrees = facing * 360 / 256, 0 = north. */
    facing: number;
    ammo: number;
    ammoReserve: number;
    inMatch: number;
    flashBlindness: number;
    playerStatus: number;
    /** 0 squad, 1 everybody. */
    pingAudience: number;
    /** 0 auto, 1 loud, 2 subtle. */
    emoteLoudness: number;
    partyVoice: number;
    partyOpen: number;
    proximityVoice: number;
    proximityOpen: number;
    /** 0 full, 1 crosshair and prompts, 2 crosshair only, 3 hidden. */
    hud: number;
    /** Photo camera in hand: 0 no, 1 yes. */
    cameraActive: number;
    /** What the camera's dial adjusts: 0 none, 1 focal length, 2 focus distance, 3 aperture. */
    cameraLens: number;
    cameraAutoFocus: number;
    /** Millimetres. */
    cameraFocal: number;
    /** f-stop × 10 (28 = f/2.8), 0 unknown. */
    cameraAperture: number;
    /** Centimetres, 65535 = infinity. */
    cameraFocus: number;
  }>;
  /** Emotes equipped in slots 0–7 (game's internal names), null for an empty slot. */
  emotes: (string | null)[];
}

/** One map condition for one hour. Names are already in the interface's language. */
export interface ArcEvent {
  /** The condition's English name: its id (same in every source), e.g. "Matriarch". */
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

/** Raid page keys that can be hidden ("emotes" is the row of emotes). */
export const RAID_KEYS = ["flashlight", "map", "inventory", "party-talk", "proximity-talk", "hud", "ping-audience", "emote-loudness", "emotes"] as const;
export type RaidKey = (typeof RAID_KEYS)[number];

export interface RaidOptions {
  /** Show the ARC Raiders Edge by itself when a match starts. */
  autoOpen: boolean;
  /** Keys not shown on the raid page. */
  hidden: RaidKey[];
  /** Entrance and highlight animations (off: everything still, apart from what shows a change of state). */
  animations: boolean;
  /** The radar behind the pages, an arc of the game's colors crossing it now and then. */
  radar: boolean;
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
  raid: RaidOptions;
  /** When the schedule was last downloaded (ms), null before the first one. */
  fetchedAt: number | null;
  /** Last download failed with both sources: the message (the cached schedule is still served). */
  error: string | null;
}

export const favMap = (mapId: string) => `map:${mapId}`;
export const favEvent = (name: string) => `event:${name}`;
export const isFavorite = (favorites: string[], e: { name: string; mapId: string }) =>
  favorites.includes(favMap(e.mapId)) || favorites.includes(favEvent(e.name));
