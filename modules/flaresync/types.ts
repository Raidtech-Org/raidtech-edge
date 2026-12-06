// FlareSync: state shared between the hub module and the Edge widget, plus the
// normalized shapes the pure compute functions work on (no I/O here).

export const FLARE_ID = "flaresync";

/** Scopes the personal key needs (one per user endpoint read), shown on the Edge's setup page too. */
export const SCOPES = ["profile:read", "stash:read", "loadout:read", "quests:read", "hideout:read", "projects:read", "rounds:read", "blueprints:read"] as const;
/** Scopes FlareSync works without (a page shows less): keys made for FlareSync 1.0 lack them. */
export const OPTIONAL_SCOPES: readonly string[] = ["blueprints:read"];

export type Text = { en: string; fr?: string };
export interface ItemRef { id: string; name: Text; rarity?: string; img?: string /* /m/flaresync/img/<id> or undefined */ }
export type ItemQty = ItemRef & { qty: number };
/**
 * `step`: how far away the need is. 1 = next (an open quest, the next workshop level, the next project phase, a
 * research one can start); 2 = the level/phase after it, a quest still locked, a research waiting for its task.
 */
export interface NeedReason { kind: "quest" | "workshop" | "project" | "research" | "tracked"; label: Text; qty: number; step: number }
/**
 * Where an item comes from, as far as ArcTracker's item list says: the ARC that drops it (`enemy`, named after its
 * parts), the kinds of places it lies in (`zones`: "Industrial", "Residential"…), traders that sell it.
 */
export interface ItemWhere {
  enemy?: Text;
  /** The named ARC's sheet, when RaiderFlare's ARC data knows it: toughness (fragile, light, sturdy, heavy, boss), weak point, the maps it spawns on. */
  arc?: { tough: string; weakness?: Text; maps: string[] };
  /** ARC that drop it among others (a common ARC material), easiest first. */
  arcs?: Text[];
  zones?: string[];
  /** `limit` a day (`refreshS`: how often it comes back), `level`: the player level it asks. */
  vendors?: { trader: string; cost: ItemQty[]; limit?: number; refreshS?: number; level?: number }[];
  craft?: CraftInfo;
}
/**
 * Crafting it: at `bench` (a workshop station id, "workbench", or "in_raid") from `level` on. `can`: how many the
 * stash makes now (0 when `blocked`): "bench" the station's level is too low, "blueprint" the blueprint is not learned,
 * "items" materials are missing.
 */
export interface CraftInfo { bench: string; benchName: Text; level: number; qty: number; cost: (ItemQty & { have: number })[]; can: number; blocked?: "bench" | "blueprint" | "items" }
/** `slots`, `weight`: the stash slots and the kilos what is still to find takes (from its stack size and weight). */
export interface NeededItem extends ItemRef { need: number; have: number; reasons: NeedReason[]; where?: ItemWhere; slots?: number; weight?: number }
/** A weapon (or other item) owned that upgrades: to what, at what cost, what the stash holds. */
export interface UpgradeRow { from: ItemRef; to: ItemRef; owned: number; cost: (ItemQty & { have: number })[]; ready: boolean; requires?: ItemRef[] }
/** `research`: a Research Station task (a weapon perk's condition), not a trader's quest. */
export interface QuestRow { id: string; name: Text; trader: string; map?: string; done: number; total: number; xp: number; ready: boolean; research?: boolean; steps: { text: Text; done: boolean }[]; rewards: ItemQty[] }
/** `map`: the API's slug ("the-spaceport"); `mapLabel`: its display name when it gives one ("Spaceport"). */
export interface RaidRow { id: string; map: string; mapLabel?: string; at: number; durationS?: number; outcome: "extracted" | "died" | "unknown"; killedBy?: string; profit?: number; value?: number; xp?: number; kills?: number; arcKills?: number; playerKills?: number; damage?: number; loot: ItemQty[] }
export interface StationRow { id: string; name: Text; level: number; max: number }
/**
 * A Research Station entry. `state`: done (researched / learned), available (can be researched), task (its Research
 * Station task is not done yet), unknown (ArcTracker does not say: outpost designs, blueprints without that scope).
 */
export interface ResearchRow extends ItemRef {
  kind: "perk" | "blueprint" | "design"; level: number; points: number; cost: (ItemQty & { have: number })[];
  state: "done" | "available" | "task" | "unknown"; task?: Text; taskGoal?: Text;
}
export interface ProjectPhase { phase: number; name?: Text; done: boolean; items: (ItemRef & { need: number; given: number; have: number })[]; rewards: ItemQty[] }
export interface ProjectRow { id: string; name: Text; phases: ProjectPhase[] }
/** The stash as ArcTracker counts it (its value, slots and categories), its items, and the loadout ("arsenal"). */
export interface StashState {
  used?: number; max?: number; value?: number;
  categories: { key: string; stacks: number; value: number }[];
  items: (ItemQty & { cat: string; value: number })[];
  loadout: { slot: "equipment" | "weapons" | "backpack" | "quick" | "safe"; items: ItemQty[] }[];
}
/** `map`: the raid's map slug (raid pop-ups), which the Edge names in its language; `mapLabel`, `text`: fallbacks. */
export interface FlarePopup { key: string; kind: "quest-step" | "quest-ready" | "station" | "raid"; text: Text; map?: string; mapLabel?: string }
export type FlareSetup = "keys-missing" | "keys-invalid" | "app-key-rejected" | "user-key-rejected" | "scope-missing" | "ok";
/**
 * Every raid ArcTracker synced from the game (not only the recent ones the Edge lists). `series`: profit, value and
 * XP of the last raids, oldest first, for the chart.
 */
export interface RaidSummary {
  count: number; profit: number; avgProfit: number; withProfit: number; value: number; avgValue: number; withValue: number;
  perMap: Record<string, number>; total?: number;
  series: { profit: number[]; value: number[]; xp: number[] };
}
export interface FlareState {
  setup: FlareSetup; setupDetail?: Text; missingScopes?: string[];
  /** When ARC Tracker's PC app data on this PC was read (ms); absent when it is not used. */
  localAt?: number;
  /** `syncedAt`: when ArcTracker last synced the account from the game (ms), when the API says. */
  fetchedAt?: number; syncedAt?: number; error?: string; retryAt?: number;
  /** `level`: only when ArcTracker gives a real one (its API says 1 for accounts whose level it does not know). */
  profile?: { name: string; level?: number };
  counters?: { ready: number; quests: number; tasks: number; toFind: number; toFindItems: number; stash?: number; stashMax?: number; stashValue?: number };
  needed: NeededItem[]; owned: NeededItem[]; quests: QuestRow[]; completedQuests: number;
  raids: RaidRow[]; raidSummary?: RaidSummary;
  stations: StationRow[]; popups: FlarePopup[];
  research?: ResearchRow[]; projects?: ProjectRow[]; stash?: StashState;
  upgrades?: UpgradeRow[];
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
  /** ArcTracker's item type ("Research", "Blueprint", "Design", "Recyclable"…). */
  type?: string;
  /** Research Station entry: level, points, items it costs, the Research Station task it waits for. */
  research?: { level: number; points: number; cost: Requirement[]; quest?: string };
  /** Kinds of places it lies in ("Industrial, Mechanical"), the ARC that drops it (code name), traders selling it. */
  foundIn?: string;
  dropEnemy?: string;
  vendors?: { trader: string; cost: Requirement[]; limit?: number; refreshS?: number; level?: number }[];
  /** How many fit in one stash slot, and the weight of one (kg). */
  stack?: number;
  weight?: number;
  /** Its recipe: the station (`craftBench`), its level, the materials, how many one craft makes, a blueprint to learn. */
  craft?: { bench: string; level: number; cost: Requirement[]; qty: number; blueprint?: boolean };
  /** What it upgrades into, the cost, and items the upgrade asks to own first. */
  upgrades?: { to: string; cost: Requirement[]; requires?: string[] }[];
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
  /** A Research Station task (`kind: "research"` in ArcTracker's list), not a trader's quest. */
  research?: boolean;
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
  phases: { phase: number; name?: Text; requirements: Requirement[]; rewards?: Requirement[] }[];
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
  /** ArcTracker's own stash figures: value, slots, per category (key, stacks, value); each item's category key. */
  stashInfo?: { value?: number; used?: number; max?: number; categories: { key: string; stacks: number; value: number }[]; catOf: Record<string, string> };
  /** The loadout by slot, as the game lays it out. */
  loadoutSlots?: { slot: "equipment" | "weapons" | "backpack" | "quick" | "safe"; items: { itemId: string; qty: number }[] }[];
  /** Blueprints learned (item ids); undefined when the key may not read them. */
  blueprintsLearned?: Set<string>;
  /** How many rounds ArcTracker holds in all (its pagination total). */
  roundsTotal?: number;
  // From ARC Tracker's PC app on this PC (local.ts), when there:
  /** The quests the game has in progress: only these are open. */
  questsOpen?: Set<string>;
  /** Research Station entries researched. */
  researched?: Set<string>;
  /** Items tracked in its overlay; `amount`: how many it aims for. */
  tracked?: { itemId: string; amount?: number }[];
}

// ---- ARC Tracker's PC app data on this PC (read by local.ts) ----

export interface LocalQuest { state: string; done?: number; total?: number }
/** ARC Tracker's raid totals (its overlay's own figures). */
export interface LocalRaids {
  count: number; profit?: number; profitRaids?: number; value?: number; valueRaids?: number; xp?: number;
  perMap: Record<string, number>;
}
export interface LocalData {
  /** When the file last changed (ms). */
  at: number;
  level?: number;
  /** Items tracked in the overlay (removed ones left out); `amount`: how many it aims for, when set. */
  tracked: { itemId: string; amount?: number }[];
  quests: Map<string, LocalQuest>;
  /** Research Station entry -> ARC Tracker's value (0: not researched). */
  research: Map<string, number>;
  blueprints: Map<string, boolean>;
  raids?: LocalRaids;
}
