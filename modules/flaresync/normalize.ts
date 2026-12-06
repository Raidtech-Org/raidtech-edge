// FlareSync: ArcTracker's answers → the normalized shapes of types.ts.
//
// Public data: shapes read on https://arctracker.io/api/* in December 2026 (items as an array under `items`;
// quests, hideout modules and projects as records keyed by id). User data: shapes read on the real /api/v2/user/*
// answers in December 2026 (stash items + overflow + syncedAt, quests[].completed, projects' phases with
// requirements[].submitted, rounds with roundEndedAt / durationMs / netValue / valueExtracted / mapName). Every field
// stays optional, several names are tried, and nothing here throws: an entry we can't read is skipped, a section we
// can't read at all is logged.
import { itemRef } from "./compute.ts";
import type { PubItem, PubProject, PubQuest, PubStation, PublicData, RaidRow, Requirement, Text, UserData } from "./types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 200): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined;
const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
function pick(o: Obj, keys: readonly string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
}
/** Multilingual { en, fr, de… } (or a plain string) → { en, fr }. */
function text(v: unknown): Text | undefined {
  if (typeof v === "string") return v.trim() ? { en: v.trim() } : undefined;
  if (!isObj(v)) return undefined;
  const en = str(v.en) ?? Object.values(v).map((x) => str(x)).find(Boolean);
  if (!en) return undefined;
  const fr = str(v.fr);
  return fr ? { en, fr } : { en };
}
/** A list given as an array or as a record keyed by id: [key?, value]. */
function entries(v: unknown): [string | undefined, unknown][] {
  if (Array.isArray(v)) return v.map((x) => [undefined, x]);
  if (isObj(v)) return Object.entries(v);
  return [];
}
const values = (v: unknown) => entries(v).map(([, x]) => x);
/** `v[key]`, or `v.data[key]`, or `v` itself when it is already the list. */
function section(v: unknown, keys: readonly string[]): unknown {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return undefined;
  for (const k of keys) if (v[k] !== undefined && v[k] !== null) return v[k];
  if (v.data !== undefined) return section(v.data, keys);
  return undefined;
}
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function reqs(v: unknown): Requirement[] {
  const out: Requirement[] = [];
  for (const r of values(v)) {
    if (!isObj(r)) continue;
    const itemId = str(pick(r, ["itemId", "item_id", "id"]));
    const qty = num(pick(r, ["quantity", "qty", "amount", "count"])) ?? 1;
    if (itemId && qty > 0) out.push({ itemId, qty });
  }
  return out;
}

/** { itemId: qty } (research costs, trader prices) → requirements. */
function dictReqs(v: unknown): Requirement[] {
  if (!isObj(v)) return reqs(v);
  const out: Requirement[] = [];
  for (const [itemId, q] of Object.entries(v)) {
    const qty = num(q);
    if (qty !== undefined && qty > 0) out.push({ itemId, qty });
  }
  return out;
}

export const IMAGE_HOST = "cdn.arctracker.io";
/** The picture URL if it is on ArcTracker's CDN over https, else nothing (we never fetch anything else). */
export function imageUrl(v: unknown): string | undefined {
  const s = str(v, 500);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname === IMAGE_HOST ? u.href : undefined;
  } catch {
    return undefined;
  }
}

// ---- public data ----

export interface PublicRaw { items: unknown; quests: unknown; hideout: unknown; projects: unknown }

/** Seconds or ms or ISO → ms. */
function time(v: unknown): number | undefined {
  const n = num(v);
  if (n !== undefined) return n > 1e12 ? n : n > 0 ? n * 1000 : undefined;
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : undefined;
  }
  return undefined;
}

export function toPublicData(raw: PublicRaw): PublicData {
  const items = new Map<string, PubItem>();
  for (const v of values(section(raw.items, ["items"]))) {
    if (!isObj(v)) continue;
    const id = str(v.id);
    const name = text(v.name);
    if (!id || !name) continue;
    const it: PubItem = { id, name, value: Math.max(0, num(v.value) ?? 0) };
    const rarity = str(v.rarity, 40);
    if (rarity) it.rarity = rarity;
    if (isObj(v.recyclesInto)) {
      const rec: Record<string, number> = {};
      for (const [m, q] of Object.entries(v.recyclesInto)) {
        const n = num(q);
        if (n !== undefined && n > 0) rec[m] = n;
      }
      if (Object.keys(rec).length) it.recyclesInto = rec;
    }
    const image = imageUrl(pick(v, ["imageFilename", "image", "imageUrl"]));
    if (image) it.image = image;
    const type = str(v.type, 40);
    if (type) it.type = type;
    // Research Station entry: { station, level, points, cost: { itemId: qty }, requires: [{ questId }] }.
    const rs = values(v.research).find((r) => isObj(r) && (r.station === undefined || r.station === "research_station"));
    if (isObj(rs)) {
      const level = num(rs.level);
      if (level !== undefined) {
        const research: NonNullable<PubItem["research"]> = { level, points: Math.max(0, num(rs.points) ?? 0), cost: dictReqs(rs.cost) };
        const quest = values(rs.requires).map((x) => (isObj(x) ? str(x.questId) : undefined)).find(Boolean);
        if (quest) research.quest = quest;
        it.research = research;
      }
    }
    const foundIn = str(v.foundIn, 120);
    if (foundIn) it.foundIn = foundIn;
    const cls = isObj(v.mechanics) && isObj(v.mechanics.classification) ? v.mechanics.classification : undefined;
    const enemy = cls && Array.isArray(cls.dropEnemy) ? str(cls.dropEnemy[0], 60) : undefined;
    if (enemy) it.dropEnemy = enemy;
    // Traders: { trader, cost: { itemId: qty }, limit, refreshSeconds, requiredLevel }.
    const vendors: NonNullable<PubItem["vendors"]> = [];
    for (const s of values(v.vendors)) {
      if (!isObj(s)) continue;
      const trader = str(s.trader, 60);
      if (!trader) continue;
      const vd: NonNullable<PubItem["vendors"]>[number] = { trader, cost: dictReqs(s.cost) };
      const limit = num(s.limit);
      const refreshS = num(s.refreshSeconds);
      const level = num(s.requiredLevel);
      if (limit !== undefined && limit > 0) vd.limit = limit;
      if (refreshS !== undefined && refreshS > 0) vd.refreshS = refreshS;
      if (level !== undefined && level > 0) vd.level = level;
      vendors.push(vd);
    }
    if (vendors.length) it.vendors = vendors;
    const stack = num(v.stackSize);
    if (stack !== undefined && stack >= 1) it.stack = stack;
    const weight = num(v.weightKg);
    if (weight !== undefined && weight >= 0) it.weight = weight;
    // Recipe: { recipe: { itemId: qty }, craftBench, stationLevelRequired, craftQuantity, blueprintLocked }.
    const recipe = dictReqs(v.recipe);
    const bench = str(v.craftBench, 40);
    if (recipe.length && bench) {
      const craft: NonNullable<PubItem["craft"]> = { bench, level: Math.max(0, num(v.stationLevelRequired) ?? 0), cost: recipe, qty: Math.max(1, num(v.craftQuantity) ?? 1) };
      if (v.blueprintLocked === true) craft.blueprint = true;
      it.craft = craft;
    }
    // Upgrades: { to, cost: { itemId: qty }, requires: [{ itemId }] }, one or a list.
    const ups: NonNullable<PubItem["upgrades"]> = [];
    for (const u of Array.isArray(v.upgrades) ? v.upgrades : [v.upgrades]) {
      if (!isObj(u)) continue;
      const to = str(u.to, 80);
      if (!to) continue;
      const up: NonNullable<PubItem["upgrades"]>[number] = { to, cost: dictReqs(u.cost) };
      const requires = values(u.requires).map((r) => (isObj(r) ? str(r.itemId) : str(r))).filter((x): x is string => !!x);
      if (requires.length) up.requires = requires;
      ups.push(up);
    }
    if (ups.length) it.upgrades = ups;
    items.set(id, it);
  }

  const quests: PubQuest[] = [];
  for (const v of values(section(raw.quests, ["quests"]))) {
    if (!isObj(v)) continue;
    const id = str(v.id);
    const name = text(v.name);
    if (!id || !name) continue;
    const map = Array.isArray(v.map) ? str(v.map[0]) : str(v.map);
    const q: PubQuest = {
      id, name,
      trader: str(v.trader, 60) ?? "",
      xp: num(v.xp) ?? 0,
      objectives: values(v.objectives).map(text).filter((t): t is Text => !!t),
      requiredItemIds: reqs(v.requiredItemIds),
      rewards: reqs(v.rewardItemIds ?? v.rewards),
    };
    if (map) q.map = map;
    if (v.kind === "research" || /^research station$/i.test(q.trader)) q.research = true;
    const slug = str(v.slug);
    if (slug) q.slug = slug;
    if (Array.isArray(v.previousQuestIds)) q.previous = v.previousQuestIds.map((x) => str(x)).filter((x): x is string => !!x);
    quests.push(q);
  }

  const hideout: PubStation[] = [];
  for (const v of values(section(raw.hideout, ["hideoutModules", "modules", "hideout"]))) {
    if (!isObj(v)) continue;
    const id = str(v.id);
    const name = text(v.name);
    if (!id || !name) continue;
    const levels: PubStation["levels"] = [];
    for (const l of values(v.levels)) {
      if (!isObj(l)) continue;
      const level = num(l.level);
      if (level !== undefined && level >= 1) levels.push({ level, requirements: reqs(l.requirementItemIds ?? l.requirements) });
    }
    if (levels.length) hideout.push({ id, name, levels: levels.sort((a, b) => a.level - b.level) });
  }

  const projects: PubProject[] = [];
  for (const v of values(section(raw.projects, ["projects"]))) {
    if (!isObj(v) || v.disabled === true) continue;
    const id = str(v.id);
    const name = text(v.name);
    if (!id || !name) continue;
    const phases: PubProject["phases"] = [];
    for (const p of values(v.phases)) {
      if (!isObj(p)) continue;
      const phase = num(p.phase);
      if (phase === undefined || phase < 1) continue;
      const ph: PubProject["phases"][number] = { phase, requirements: reqs(p.requirementItemIds ?? p.requirements) };
      const pname = text(p.name);
      if (pname) ph.name = pname;
      const rewards = reqs(p.rewards ?? p.rewardItemIds);
      if (rewards.length) ph.rewards = rewards;
      phases.push(ph);
    }
    const pr: PubProject = { id, name, phases: phases.sort((a, b) => a.phase - b.phase) };
    const s = time(v.startDate);
    const e = time(v.endDate);
    if (s !== undefined) pr.startsAt = s;
    if (e !== undefined) pr.endsAt = e;
    projects.push(pr);
  }

  return { items, quests, hideout, projects };
}

/** What public.json keeps (a Map is not JSON). `v`: its layout; an older one is fetched again. */
export const CACHE_V = 2;
export interface PublicCache { v: number; fetchedAt: number; items: PubItem[]; quests: PubQuest[]; hideout: PubStation[]; projects: PubProject[] }
export const toCache = (p: PublicData, fetchedAt: number): PublicCache =>
  ({ v: CACHE_V, fetchedAt, items: [...p.items.values()], quests: p.quests, hideout: p.hideout, projects: p.projects });
export function fromCache(c: unknown): { pub: PublicData; fetchedAt: number } | undefined {
  if (!isObj(c) || c.v !== CACHE_V || !Array.isArray(c.items) || !Array.isArray(c.quests) || !Array.isArray(c.hideout) || !Array.isArray(c.projects)) return undefined;
  const fetchedAt = num(c.fetchedAt);
  if (fetchedAt === undefined) return undefined;
  const items = new Map<string, PubItem>();
  for (const i of c.items as PubItem[]) if (isObj(i) && typeof i.id === "string") items.set(i.id, i);
  return { pub: { items, quests: c.quests as PubQuest[], hideout: c.hideout as PubStation[], projects: c.projects as PubProject[] }, fetchedAt };
}

// ---- user data ----

/** Each user endpoint's `data` (null: 404, no data yet; undefined: not asked). */
export interface UserRaw { profile?: unknown; stash?: unknown; loadout?: unknown; quests?: unknown; hideout?: unknown; projects?: unknown; rounds?: unknown; blueprints?: unknown }
export interface Profile { name: string; level?: number }

/** Resolves an id the API gives (id, slug, other spelling) to ours; unknown ids stay as they are. */
function resolver(ids: Iterable<[string, string | undefined]>) {
  const m = new Map<string, string>();
  for (const [id, alt] of ids) {
    for (const s of [id, alt]) if (s) { m.set(s, id); m.set(key(s), id); }
  }
  return (v: string) => m.get(v) ?? m.get(key(v)) ?? v;
}

/** Something in it besides empty lists and objects. */
const hasContent = (v: unknown): boolean =>
  Array.isArray(v) ? v.some(hasContent) : isObj(v) ? Object.values(v).some(hasContent) : v !== undefined && v !== null;
const outline = (v: unknown) => (isObj(v) ? `{${Object.keys(v).slice(0, 12).join(", ")}}` : Array.isArray(v) ? `[${v.length}]` : typeof v);

const ITEM_ID_KEYS = ["itemId", "item_id", "gameId", "game_id"] as const;
const QTY_KEYS = ["quantity", "qty", "amount", "count", "stack", "stackCount"] as const;

function stashOf(v: unknown, itemOf: (s: string) => string, known: (id: string) => boolean) {
  const out: { itemId: string; qty: number }[] = [];
  for (const e of values(section(v, ["items", "stash", "slots", "inventory"]))) {
    if (!isObj(e)) continue;
    let id = str(pick(e, ITEM_ID_KEYS)) ?? (isObj(e.item) ? str(pick(e.item, ["id", ...ITEM_ID_KEYS])) : undefined);
    if (!id) {
      const plain = str(e.id);
      if (plain && known(itemOf(plain))) id = plain; // a bare `id` may be the slot's: only when it is an item's
    }
    if (!id) continue;
    const qty = num(pick(e, QTY_KEYS)) ?? 1;
    if (qty > 0) out.push({ itemId: itemOf(id), qty });
  }
  return out;
}

/** "Enriched item data" the API may add to an entry: recipes and costs name items we don't hold. */
const ITEM_INFO_KEYS = new Set(["item", "name", "description", "recipe", "recyclesInto", "salvagesInto", "repairCost", "upgradeCost", "craftCost", "effects", "mechanics", "research", "vendors", "foundIn", "compatibleWith", "upgrades", "upgradesTo", "repairMaterials"]);

/** The loadout: items in slots, nested (a weapon's attachments), whatever the layout. */
function loadoutOf(v: unknown, itemOf: (s: string) => string, known: (id: string) => boolean) {
  const out: { itemId: string; qty: number }[] = [];
  const walk = (x: unknown, depth: number) => {
    if (depth > 6) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; }
    if (!isObj(x)) return;
    let id = str(pick(x, ITEM_ID_KEYS)) ?? (isObj(x.item) ? str(pick(x.item, ["id", ...ITEM_ID_KEYS])) : undefined);
    if (!id) {
      const plain = str(x.id);
      if (plain && known(itemOf(plain))) id = plain;
    }
    if (id) {
      const qty = num(pick(x, QTY_KEYS)) ?? 1;
      if (qty > 0) out.push({ itemId: itemOf(id), qty });
    }
    for (const [k, y] of Object.entries(x)) if (!ITEM_INFO_KEYS.has(k) && typeof y === "object") walk(y, depth + 1);
  };
  walk(v, 0);
  return out;
}

const DONE_RE = /^(complete|completed|done|finished|turned.?in|handed.?in)$/i;
/** A count given as a number or as the list of what is done. */
function count(v: unknown): number | undefined {
  if (Array.isArray(v)) return v.length;
  return num(v);
}

function questsOf(v: unknown, questOf: (s: string) => string) {
  const done = new Set<string>();
  const progress = new Map<string, number>();
  const d = isObj(v) && isObj(v.data) ? v.data : v;
  // Lists of done quest ids.
  if (isObj(d)) for (const k of ["completed", "completedQuests", "completedQuestIds", "done"]) {
    if (Array.isArray(d[k])) for (const x of d[k] as unknown[]) {
      const id = str(x) ?? (isObj(x) ? str(pick(x, ["questId", "quest_id", "id", "slug"])) : undefined);
      if (id) done.add(questOf(id));
    }
  }
  const list = section(d, ["quests", "progress", "items", "inProgress"]);
  for (const [k, e] of entries(list)) {
    if (e === true && k) { done.add(questOf(k)); continue; }
    if (!isObj(e)) continue;
    const raw = str(pick(e, ["questId", "quest_id", "id", "slug"])) ?? k;
    if (!raw) continue;
    const id = questOf(raw);
    const status = str(pick(e, ["status", "state"]));
    if (e.completed === true || e.isCompleted === true || e.done === true || (status && DONE_RE.test(status))) { done.add(id); continue; }
    let n = count(pick(e, ["completedObjectives", "objectivesCompleted", "completedSteps", "stepsCompleted", "objectivesDone", "progress"]));
    if (n === undefined && Array.isArray(e.objectives))
      n = (e.objectives as unknown[]).filter((o) => isObj(o) && (o.completed === true || o.done === true || o.isCompleted === true)).length;
    if (n !== undefined && n >= 0) progress.set(id, n);
  }
  return { done, progress };
}

function levelsOf(v: unknown, listKeys: readonly string[], idKeys: readonly string[], valueKeys: readonly string[], idOf: (s: string) => string, current = false) {
  const out = new Map<string, number>();
  for (const [k, e] of entries(section(v, listKeys))) {
    if (typeof e === "number" && k) { out.set(idOf(k), e); continue; }
    if (!isObj(e)) continue;
    const raw = str(pick(e, idKeys)) ?? k;
    if (!raw) continue;
    let n = count(pick(e, valueKeys));
    if (n === undefined && current) {
      const cur = num(pick(e, ["currentPhase", "current_phase"]));
      if (cur !== undefined) n = Math.max(0, cur - 1); // working on phase N: N-1 done
    }
    if (n === undefined && Array.isArray(e.phases))
      n = (e.phases as unknown[]).filter((p) => isObj(p) && (p.completed === true || p.done === true || p.isCompleted === true)).length;
    if (n !== undefined && n >= 0) out.set(idOf(raw), n);
  }
  return out;
}

/** Per project, what is already handed in for its first phase not done: { phase, itemId -> submitted }. */
function submittedOf(v: unknown, projectOf: (s: string) => string, itemOf: (s: string) => string) {
  const out = new Map<string, { phase: number; items: Map<string, number> }>();
  for (const [k, e] of entries(section(v, ["projects", "progress"]))) {
    if (!isObj(e) || !Array.isArray(e.phases)) continue;
    const raw = str(pick(e, ["projectId", "project_id", "id", "slug"])) ?? k;
    if (!raw) continue;
    const open = (e.phases as unknown[])
      .filter((p): p is Obj => isObj(p) && num(p.phase) !== undefined && p.completed !== true && p.done !== true && p.isCompleted !== true)
      .sort((a, b) => num(a.phase)! - num(b.phase)!)[0];
    if (!open) continue;
    const items = new Map<string, number>();
    for (const r of values(open.requirements)) {
      if (!isObj(r)) continue;
      const itemId = str(pick(r, ["itemId", "item_id", "id"]));
      const n = num(pick(r, ["submitted", "delivered", "handedIn", "contributed"]));
      if (itemId && n !== undefined && n > 0) items.set(itemOf(itemId), (items.get(itemOf(itemId)) ?? 0) + n);
    }
    if (items.size) out.set(projectOf(raw), { phase: num(open.phase)!, items });
  }
  return out;
}

/** When the account was last synced from the game (ms): the latest `syncedAt` among the sections that give one. */
export function syncedOf(raw: UserRaw): number | undefined {
  let best: number | undefined;
  const see = (v: unknown) => {
    const t = typeof v === "string" ? time(v) : undefined; // ISO only: a bare number could be anything
    if (t !== undefined && (best === undefined || t > best)) best = t;
  };
  for (const s of [raw.stash, raw.loadout, raw.rounds]) {
    if (!isObj(s)) continue;
    see(s.syncedAt);
    if (isObj(s.data)) see(s.data.syncedAt);
  }
  for (const r of values(section(raw.rounds, ["rounds"]))) if (isObj(r)) see(r.syncedAt);
  return best;
}

function outcomeOf(v: unknown): RaidRow["outcome"] {
  const s = (str(v) ?? "").toLowerCase();
  if (/extract|surviv|success|escaped/.test(s)) return "extracted";
  if (/die|dead|death|kill|knock|fail|lost|downed/.test(s)) return "died";
  return "unknown";
}

function sumOf(v: unknown): number | undefined {
  if (isObj(v)) {
    let n = 0;
    let any = false;
    for (const x of Object.values(v)) { const y = num(x); if (y !== undefined) { n += y; any = true; } }
    return any ? n : undefined;
  }
  return num(v);
}

export function toRounds(v: unknown, pub: PublicData): RaidRow[] {
  const itemOf = resolver([...pub.items.keys()].map((id) => [id, undefined] as [string, undefined]));
  const out: RaidRow[] = [];
  for (const e of values(section(v, ["rounds", "items", "history", "raids"]))) {
    if (!isObj(e)) continue;
    const id = str(pick(e, ["id", "roundId", "round_id", "matchId", "match_id"]));
    if (!id) continue;
    const m = e.map;
    const map = (isObj(m) ? str(pick(m, ["slug", "id"])) ?? text(m.name)?.en : str(pick(e, ["map", "mapSlug", "map_slug", "mapId", "mapName"]))) ?? "unknown";
    const at = time(pick(e, ["roundEndedAt", "endedAt", "ended_at", "finishedAt", "startedAt", "started_at", "createdAt", "created_at", "date", "timestamp", "playedAt"])) ?? 0;
    const row: RaidRow = { id, map, at, outcome: outcomeOf(pick(e, ["outcome", "result", "status"])), loot: [] };
    const mapLabel = str(e.mapName, 60) ?? (isObj(m) ? text(m.name)?.en : undefined);
    if (mapLabel && mapLabel !== map) row.mapLabel = mapLabel;
    const killer = pick(e, ["killedBy", "killed_by", "killer"]);
    const killedBy = isObj(killer) ? str(pick(killer, ["name", "displayName", "type"])) ?? text(killer.name)?.en : str(killer);
    if (killedBy) row.killedBy = killedBy;
    const ms = num(pick(e, ["durationMs", "duration_ms"]));
    const nums: [keyof RaidRow, unknown][] = [
      ["durationS", ms !== undefined ? ms / 1000 : pick(e, ["durationS", "durationSeconds", "duration_s", "duration"])],
      // Profit: what the raid earned net of what was brought in; value: what was brought back out.
      ["profit", pick(e, ["netValue", "profit", "netProfit", "net_profit", "net"])],
      ["value", pick(e, ["valueExtracted", "value", "lootValue", "loot_value", "totalValue", "extractedValue"])],
      ["xp", pick(e, ["xp", "xpGained", "xp_gained", "experience", "score"])],
      ["kills", sumOf(pick(e, ["kills", "killCount", "kill_count"]))],
      ["arcKills", pick(e, ["arcKills", "arc_kills"])],
      ["playerKills", pick(e, ["playerKills", "player_kills"])],
      ["damage", sumOf(pick(e, ["damage", "damageDealt", "damage_dealt", "totalDamage"]))],
    ];
    for (const [k, x] of nums) {
      const n = num(x);
      if (n !== undefined) (row as unknown as Record<string, number>)[k] = n;
    }
    // The loot as a list, or as { items: [...], totalValue, status, screenshotUrl }.
    const lootRaw = pick(e, ["loot", "lootedItems", "looted_items", "items"]);
    const lootList = isObj(lootRaw) && lootRaw.items !== undefined ? lootRaw.items : lootRaw;
    for (const l of values(lootList)) {
      if (!isObj(l)) continue;
      const lid = str(pick(l, [...ITEM_ID_KEYS, "id"])) ?? (isObj(l.item) ? str(pick(l.item, ["id", ...ITEM_ID_KEYS])) : undefined);
      const qty = num(pick(l, QTY_KEYS)) ?? 1;
      if (lid && qty > 0) row.loot.push({ ...itemRef(pub, itemOf(lid)), qty });
    }
    out.push(row);
  }
  return out;
}

/** The data object of an endpoint's answer ({ data: {...} } or the object itself). */
const dataOf = (v: unknown): Obj | undefined => (isObj(v) ? (isObj(v.data) ? v.data : v) : undefined);

/** ArcTracker's stash figures: { value, slots: { used, max }, categories: [{ category: n, key, stacks, value }] }. */
function stashInfoOf(v: unknown, itemOf: (s: string) => string): UserData["stashInfo"] {
  const d = dataOf(v);
  if (!d) return undefined;
  const keyOf = new Map<number, string>();
  const categories: NonNullable<UserData["stashInfo"]>["categories"] = [];
  for (const c of values(d.categories)) {
    if (!isObj(c)) continue;
    const k = str(c.key, 40);
    if (!k) continue;
    const n = num(c.category);
    if (n !== undefined) keyOf.set(n, k);
    categories.push({ key: k, stacks: Math.max(0, num(c.stacks) ?? 0), value: Math.max(0, num(c.value) ?? 0) });
  }
  const catOf: Record<string, string> = {};
  for (const e of values(d.items)) {
    if (!isObj(e)) continue;
    const id = str(pick(e, ITEM_ID_KEYS));
    const c = num(e.category);
    const k = c !== undefined ? keyOf.get(c) : str(e.category, 40);
    if (id && k) catOf[itemOf(id)] = k;
  }
  const info: NonNullable<UserData["stashInfo"]> = { categories, catOf };
  const value = num(d.value);
  if (value !== undefined) info.value = value;
  if (isObj(d.slots)) {
    const used = num(d.slots.used);
    const max = num(d.slots.max);
    if (used !== undefined) info.used = used;
    if (max !== undefined) info.max = max;
  }
  return value === undefined && !categories.length && info.used === undefined ? undefined : info;
}

const SLOT_KEYS: [NonNullable<UserData["loadoutSlots"]>[number]["slot"], string[]][] = [
  ["equipment", ["augment", "shield"]],
  ["weapons", ["weapon1", "weapon2"]],
  ["backpack", ["backpack"]],
  ["quick", ["quickItems", "quickUse"]],
  ["safe", ["safePocket"]],
];
/** The loadout by slot ({ loadout: { augment, shield, weapon1, weapon2, backpack[], quickItems[], safePocket[] } }). */
function loadoutSlotsOf(v: unknown, itemOf: (s: string) => string): UserData["loadoutSlots"] {
  const d = dataOf(v);
  const l = d && isObj(d.loadout) ? d.loadout : d;
  if (!l) return undefined;
  const out: NonNullable<UserData["loadoutSlots"]> = [];
  for (const [slot, keys] of SLOT_KEYS) {
    const items: { itemId: string; qty: number }[] = [];
    for (const k of keys) {
      const x = l[k];
      for (const e of Array.isArray(x) ? x : [x]) {
        if (!isObj(e)) continue;
        const id = str(pick(e, ITEM_ID_KEYS)) ?? (isObj(e.item) ? str(pick(e.item, ["id", ...ITEM_ID_KEYS])) : undefined);
        const qty = num(pick(e, QTY_KEYS)) ?? 1;
        if (id && qty > 0) items.push({ itemId: itemOf(id), qty });
      }
    }
    if (items.length) out.push({ slot, items });
  }
  return out.length ? out : undefined;
}

/** Learned blueprints ({ blueprints: [{ id, learned }] }); undefined when not read. */
function blueprintsOf(v: unknown, itemOf: (s: string) => string): Set<string> | undefined {
  const list = section(v, ["blueprints"]);
  if (!Array.isArray(list)) return undefined;
  const out = new Set<string>();
  for (const b of list) {
    if (!isObj(b) || b.learned !== true) continue;
    const id = str(pick(b, ["id", "itemId", "targetItemId"]));
    if (id) out.add(itemOf(id));
  }
  return out;
}

/** How many rounds ArcTracker holds (rounds' pagination total). */
export function roundsTotalOf(v: unknown): number | undefined {
  const d = dataOf(v);
  const p = d && isObj(d.pagination) ? d.pagination : undefined;
  return p ? num(p.total) : undefined;
}

function profileOf(v: unknown): Profile | undefined {
  if (!isObj(v)) return undefined;
  const p = isObj(v.user) ? v.user : isObj(v.profile) ? v.profile : v;
  const name = str(pick(p, ["username", "displayName", "display_name", "name", "embarkName", "embark_name"]), 60);
  const level = num(pick(p, ["level", "playerLevel", "player_level"]));
  if (!name && level === undefined) return undefined;
  // ArcTracker answers 1 for accounts whose level it does not know: no level rather than a wrong one.
  return level !== undefined && level > 1 ? { name: name ?? "", level } : { name: name ?? "" };
}

export function toUserData(raw: UserRaw, pub: PublicData, warn: (msg: string) => void = () => {}): { user: UserData; profile?: Profile } {
  const itemOf = resolver([...pub.items.keys()].map((id) => [id, undefined] as [string, undefined]));
  const known = (id: string) => pub.items.has(id);
  const questOf = resolver(pub.quests.map((q) => [q.id, q.slug] as [string, string | undefined]));
  const stationOf = resolver(pub.hideout.map((s) => [s.id, undefined] as [string, undefined]));
  const projectOf = resolver(pub.projects.map((p) => [p.id, undefined] as [string, undefined]));
  const guard = <T>(name: string, v: unknown, read: () => T, empty: (t: T) => boolean): T => {
    let t: T;
    try {
      t = read();
    } catch (err) {
      warn(`${name}: could not read it (${err instanceof Error ? err.message : String(err)})`);
      return undefined as T;
    }
    if (empty(t) && hasContent(v)) warn(`${name}: unexpected shape ${outline(isObj(v) && v.data !== undefined ? v.data : v)}, nothing read`);
    return t;
  };

  const stash = guard("stash", raw.stash, () => stashOf(raw.stash, itemOf, known), (t) => t.length === 0) ?? [];
  // Items past the stash's slots (`overflow`): still the player's.
  const overflowRaw = isObj(raw.stash) ? raw.stash.overflow ?? (isObj(raw.stash.data) ? raw.stash.data.overflow : undefined) : undefined;
  const overflow = Array.isArray(overflowRaw) ? guard("stash overflow", undefined, () => stashOf(overflowRaw, itemOf, known), () => false) ?? [] : [];
  const loadout = guard("loadout", raw.loadout, () => loadoutOf(raw.loadout, itemOf, known), (t) => t.length === 0) ?? [];
  const q = guard("quests", raw.quests, () => questsOf(raw.quests, questOf), (t) => t.done.size === 0 && t.progress.size === 0) ?? { done: new Set<string>(), progress: new Map<string, number>() };
  const stations = guard("hideout", raw.hideout, () => levelsOf(raw.hideout, ["modules", "hideoutModules", "hideout", "stations", "levels"], ["moduleId", "module_id", "stationId", "station_id", "id", "slug"], ["level", "currentLevel", "current_level", "upgradeLevel"], stationOf), (t) => t.size === 0) ?? new Map<string, number>();
  const projectPhasesDone = guard("projects", raw.projects, () => levelsOf(raw.projects, ["projects", "progress"], ["projectId", "project_id", "id", "slug"], ["completedPhases", "phasesCompleted", "phases_completed", "completed_phases", "phasesDone"], projectOf, true), (t) => t.size === 0) ?? new Map<string, number>();
  const projectSubmitted = guard("project submissions", undefined, () => submittedOf(raw.projects, projectOf, itemOf), () => false) ?? new Map();
  const rounds = guard("rounds", raw.rounds, () => toRounds(raw.rounds, pub), (t) => t.length === 0) ?? [];
  const profile = guard("profile", raw.profile, () => profileOf(raw.profile), (t) => t === undefined);
  const syncedAt = guard("syncedAt", undefined, () => syncedOf(raw), () => false);

  const stashInfo = guard("stash info", undefined, () => stashInfoOf(raw.stash, itemOf), () => false);
  const loadoutSlots = guard("loadout slots", undefined, () => loadoutSlotsOf(raw.loadout, itemOf), () => false);
  const blueprintsLearned = raw.blueprints === undefined ? undefined : guard("blueprints", raw.blueprints, () => blueprintsOf(raw.blueprints, itemOf), (t) => t === undefined);
  const roundsTotal = guard("rounds total", undefined, () => roundsTotalOf(raw.rounds), () => false);

  const user: UserData = { stash, loadout, questsDone: q.done, questProgress: q.progress, stations, projectPhasesDone, rounds };
  if (stashInfo) user.stashInfo = stashInfo;
  if (loadoutSlots) user.loadoutSlots = loadoutSlots;
  if (blueprintsLearned) user.blueprintsLearned = blueprintsLearned;
  if (roundsTotal !== undefined) user.roundsTotal = roundsTotal;
  if (overflow.length) user.overflow = overflow;
  if (projectSubmitted.size) user.projectSubmitted = projectSubmitted;
  if (syncedAt !== undefined) user.syncedAt = syncedAt;
  return profile ? { user, profile } : { user };
}
