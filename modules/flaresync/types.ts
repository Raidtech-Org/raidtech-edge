// FlareSync: state shared between the hub module and the Edge widget, plus the
// normalized shapes the pure compute functions work on (no I/O here).

export const FLARE_ID = "flaresync";

/** Scopes the personal key needs (one per user endpoint read), shown on the Edge's setup page too. */
export const SCOPES = ["profile:read", "stash:read", "loadout:read", "quests:read", "hideout:read", "projects:read", "rounds:read"] as const;

export type Text = { en: string; fr?: string };
export interface ItemRef { id: string; name: Text; rarity?: string; img?: string /* /m/flaresync/img/<id> or undefined */ }
/**
 * `step`: how far away the need is. 1 = next (an open quest, the next workshop level, the next project phase);
 * 2 = the level/phase after it, or a quest still locked behind others; and so on.
 */
export interface NeedReason { kind: "quest" | "workshop" | "project"; label: Text; qty: number; step: number }
export interface NeededItem extends ItemRef { need: number; have: number; reasons: NeedReason[] }
/**
 * `spare` (keep only): how many the stash holds beyond every remaining need, which can go. `stackValue`: qty × what the
 * verdict gets for one (materials for recycle, the sell price otherwise).
 */
export interface Verdict extends ItemRef { kind: "keep" | "sell" | "recycle"; qty: number; sell: number; materials: number; stackValue: number; spare?: number }
export interface QuestRow { id: string; name: Text; trader: string; map?: string; done: number; total: number; xp: number; ready: boolean; steps: { text: Text; done: boolean }[]; rewards: (ItemRef & { qty: number })[] }
/** `map`: the API's slug ("the-spaceport"); `mapLabel`: its display name when it gives one ("Spaceport"). */
export interface RaidRow { id: string; map: string; mapLabel?: string; at: number; durationS?: number; outcome: "extracted" | "died" | "unknown"; killedBy?: string; profit?: number; value?: number; xp?: number; kills?: number; arcKills?: number; playerKills?: number; damage?: number; loot: (ItemRef & { qty: number })[] }
export interface StationRow { id: string; name: Text; level: number; max: number }
/** `map`: the raid's map slug (raid pop-ups), which the Edge names in its language; `mapLabel`, `text`: fallbacks. */
export interface FlarePopup { key: string; kind: "quest-step" | "quest-ready" | "station" | "raid"; text: Text; map?: string; mapLabel?: string }
export type FlareSetup = "keys-missing" | "keys-invalid" | "app-key-rejected" | "user-key-rejected" | "scope-missing" | "ok";
export interface FlareState {
  setup: FlareSetup; setupDetail?: Text; missingScopes?: string[];
  /** `syncedAt`: when ArcTracker last synced the account from the game (ms), when the API says. */
  fetchedAt?: number; syncedAt?: number; error?: string; retryAt?: number;
  profile?: { name: string; level: number };
  counters?: { ready: number; quests: number; toFind: number; toFindItems: number; stash: number; stashValue: number };
  needed: NeededItem[]; owned: NeededItem[]; verdicts: Verdict[]; quests: QuestRow[]; completedQuests: number;
  raids: RaidRow[]; raidSummary?: { profit: number; avgProfit: number; perMap: Record<string, number> };
  stations: StationRow[]; popups: FlarePopup[];
}

// ---- Normalized public data (items, quests, hideout, projects) ----

export interface Requirement { itemId: string; qty: number }

export interface PubItem {
  id: string;
  name: Text;
  rarity?: string;
  /** Sell value of one unit. */
  value: number;
  /** Materials one unit recycles into: material item id -> quantity. */
  recyclesInto?: Record<string, number>;
  /** Picture URL, only ever on https://cdn.arctracker.io (served to the Edge as /m/flaresync/img/<id>). */
  image?: string;
}

export interface PubQuest {
  id: string;
  /** Other name the API may use for it ("cold-storage" for "12_cold_storage"). */
  slug?: string;
  /** Quests to finish before this one is available. */
  previous?: string[];
  name: Text;
  trader: string;
  map?: string;
  xp: number;
  objectives: Text[];
  requiredItemIds: Requirement[];
  rewards: Requirement[];
}

export interface PubStation {
  id: string;
  name: Text;
  /** One entry per level, `level` is 1-based. */
  levels: { level: number; requirements: Requirement[] }[];
}

export interface PubProject {
  id: string;
  name: Text;
  /** One entry per phase, `phase` is 1-based. */
  phases: { phase: number; requirements: Requirement[] }[];
  /** When it runs (ms): projects outside it ask for nothing. */
  startsAt?: number;
  endsAt?: number;
}

export interface PublicData {
  items: Map<string, PubItem>;
  quests: PubQuest[];
  hideout: PubStation[];
  projects: PubProject[];
}

// ---- Normalized user data ----

export interface UserData {
  stash: { itemId: string; qty: number }[];
  /** Items past the stash's slots: owned, not counted in the stash's size. */
  overflow?: { itemId: string; qty: number }[];
  loadout: { itemId: string; qty: number }[];
  questsDone: Set<string>;
  /** questId -> number of objectives done. */
  questProgress: Map<string, number>;
  /** stationId -> current level (absent = 0). */
  stations: Map<string, number>;
  /** projectId -> number of phases done. */
  projectPhasesDone: Map<string, number>;
  /** projectId -> its first phase not done and what is already handed in for it (itemId -> quantity). */
  projectSubmitted?: Map<string, { phase: number; items: Map<string, number> }>;
  rounds: RaidRow[];
  /** When ArcTracker last synced the account (ms). */
  syncedAt?: number;
}
