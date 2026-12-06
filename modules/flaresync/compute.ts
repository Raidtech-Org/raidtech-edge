// FlareSync: pure computations on normalized public + user data.

import { arcByCode, arcsDropping } from "../arc-raiders/arcs.ts";
import type { LocalData, LocalRaids } from "./types.ts";
import { FLARE_ID } from "./types.ts";
import type {
  CraftInfo, FlarePopup, FlareState, ItemRef, ItemWhere, NeedReason, NeededItem, ProjectPhase, ProjectRow, PubItem, PubQuest, PublicData,
  RaidRow, RaidSummary, Requirement, ResearchRow, StashState, Text, UpgradeRow, UserData,
} from "./types.ts";

export type { PublicData, UserData } from "./types.ts";

/** An item as the Edge shows it; its picture always goes through the hub. */
export function itemRef(pub: PublicData, id: string): ItemRef {
  const it = pub.items.get(id);
  if (!it) return { id, name: { en: id } }; // unknown to the public list: keep it, named by its id
  const r: ItemRef = { id, name: it.name };
  if (it.rarity !== undefined) r.rarity = it.rarity;
  if (it.image) r.img = `/m/${FLARE_ID}/img/${encodeURIComponent(id)}`;
  return r;
}
const ref = itemRef;

function haveMap(user: UserData): Map<string, number> {
  const have = new Map<string, number>();
  for (const e of [...user.stash, ...(user.overflow ?? []), ...user.loadout]) have.set(e.itemId, (have.get(e.itemId) ?? 0) + e.qty);
  return have;
}

export function neededItems(pub: PublicData, user: UserData): { needed: NeededItem[]; owned: NeededItem[] } {
  const have = haveMap(user);
  const byId = new Map<string, NeededItem>();
  const add = (req: Requirement, reason: Omit<NeedReason, "qty">) => {
    if (req.qty <= 0) return;
    let n = byId.get(req.itemId);
    if (!n) {
      n = { ...ref(pub, req.itemId), need: 0, have: have.get(req.itemId) ?? 0, reasons: [] };
      byId.set(req.itemId, n);
    }
    n.need += req.qty;
    n.reasons.push({ ...reason, qty: req.qty });
  };

  // Open quests only (every known earlier quest done), as the game lists them: locked ones ask for nothing yet.
  for (const q of pub.quests) {
    if (user.questsDone.has(q.id) || !questOpen(pub, user, q)) continue;
    for (const r of q.requiredItemIds) add(r, { kind: "quest", label: q.name, step: 1 });
  }
  // Weapon perks not researched yet whose task is done (researchable now) or in progress (needed once it is done), as
  // ArcTracker's overlay counts them; a perk whose task has not started asks for nothing yet.
  for (const it of pub.items.values()) {
    if (researchKind(it) !== "perk" || isResearched(user, have, it.id)) continue;
    const task = it.research!.quest;
    let step = 1;
    if (task && !user.questsDone.has(task)) {
      const q = pub.quests.find((x) => x.id === task || x.slug === task);
      if (!q || !questOpen(pub, user, q)) continue;
      step = 2;
    }
    for (const r of it.research!.cost) add(r, { kind: "research", label: it.name, step });
  }
  // Items tracked in ARC Tracker's overlay: as many as it aims for (one when it sets no amount).
  const trackedLabel: Text = { en: "in ARC Tracker", fr: "dans ARC Tracker" };
  for (const t of user.tracked ?? []) add({ itemId: t.itemId, qty: t.amount ?? 1 }, { kind: "tracked", label: trackedLabel, step: 1 });
  for (const st of pub.hideout) {
    const cur = user.stations.get(st.id) ?? 0;
    for (const lv of st.levels) {
      if (lv.level <= cur) continue;
      const label: Text = { en: `${st.name.en} ${lv.level}`, ...(st.name.fr !== undefined ? { fr: `${st.name.fr} ${lv.level}` } : {}) };
      for (const r of lv.requirements) add(r, { kind: "workshop", label, step: lv.level - cur });
    }
  }
  for (const pr of pub.projects) {
    const done = user.projectPhasesDone.get(pr.id) ?? 0;
    const sub = user.projectSubmitted?.get(pr.id);
    for (const ph of pr.phases) {
      if (ph.phase <= done) continue;
      const label: Text = { en: `${pr.name.en} ${ph.phase}`, ...(pr.name.fr !== undefined ? { fr: `${pr.name.fr} ${ph.phase}` } : {}) };
      // The phase being worked on: what is already handed in is no longer needed.
      const given = sub?.phase === ph.phase ? sub.items : undefined;
      for (const r of ph.requirements) add({ itemId: r.itemId, qty: r.qty - (given?.get(r.itemId) ?? 0) }, { kind: "project", label, step: ph.phase - done });
    }
  }
  // Nearest needs first on every item (the Edge shows the first few as chips).
  const enemies = enemyNames(pub);
  for (const n of byId.values()) {
    n.reasons.sort((a, b) => a.step - b.step || KIND_RANK[a.kind] - KIND_RANK[b.kind]);
    const where = whereOf(pub, n.id, enemies, user, have);
    if (where) n.where = where;
    // What is still to find takes this room in the stash, and this weight.
    const it = pub.items.get(n.id);
    const left = Math.max(0, n.need - n.have);
    if (it && left > 0) {
      if (it.stack) n.slots = Math.ceil(left / it.stack);
      if (it.weight) n.weight = Math.round(left * it.weight * 10) / 10;
    }
  }

  const needed: NeededItem[] = [];
  const owned: NeededItem[] = [];
  for (const n of byId.values()) (n.need <= n.have ? owned : needed).push(n);
  return { needed, owned };
}

/** In progress in the game when ARC Tracker's PC app says; else every known earlier quest done. */
export function questOpen(pub: PublicData, user: UserData, q: PubQuest): boolean {
  if (user.questsOpen) return user.questsOpen.has(q.id) || (!!q.slug && user.questsOpen.has(q.slug));
  return (q.previous ?? []).every((p) => user.questsDone.has(p) || !pub.quests.some((x) => x.id === p));
}

/** A Research Station entry researched: as ARC Tracker's PC app says, else a perk is researched once owned. */
const isResearched = (user: UserData, have: Map<string, number>, id: string) => user.researched?.has(id) ?? have.has(id);

/**
 * Folds ARC Tracker's PC app data (the game's own, through ARC Tracker Link) into the API's: quest states and steps,
 * the quests open now, research done, blueprints learned when the key may not read them, tracked items.
 */
export function withLocal(user: UserData, local: LocalData | undefined): UserData {
  if (!local) return user;
  const u: UserData = { ...user, questsDone: new Set(user.questsDone), questProgress: new Map(user.questProgress) };
  if (local.quests.size) {
    u.questsOpen = new Set();
    for (const [id, q] of local.quests) {
      if (q.state === "completed") u.questsDone.add(id);
      else u.questsDone.delete(id);
      if (q.state === "in_progress") {
        u.questsOpen.add(id);
        if (q.done !== undefined) u.questProgress.set(id, q.done);
      }
    }
  }
  if (local.research.size) u.researched = new Set([...local.research].filter(([, v]) => v > 0).map(([k]) => k));
  if (!u.blueprintsLearned && local.blueprints.size) u.blueprintsLearned = new Set([...local.blueprints].filter(([, v]) => v).map(([k]) => k));
  u.tracked = local.tracked;
  return u;
}

/** What a Research Station entry unlocks: a weapon perk (it waits for a task), a blueprint, an outpost design. */
export function researchKind(it: PubItem): ResearchRow["kind"] | undefined {
  if (!it.research) return undefined;
  if (it.research.quest || /^research$/i.test(it.type ?? "")) return "perk";
  if (/blueprint/i.test(it.type ?? "") || it.id.endsWith("_blueprint")) return "blueprint";
  return "design";
}

// ---- Where to find an item ----

const firstWord = (s: string) => s.trim().split(/\s+/)[0] ?? s;
/** "Réacteur de Reine" → "Reine", "Pilote d'Artificier" → "Artificier", "… endommagé" dropped. */
function frEnemy(s: string): string {
  const t = s.replace(/\s+endommagée?s?$/i, "").trim();
  const m = /(?:\s(?:de|du|des)\s|\sd['’])([^]*)$/i.exec(t);
  return (m ? m[1]! : t).trim();
}
/**
 * ARC code name → its name: RaiderFlare's ARC data when it knows the ARC, else read on the parts it drops
 * ("Queen Reactor" → Queen; "Réacteur de Reine" → Reine).
 */
function enemyNames(pub: PublicData): Map<string, Text> {
  const out = new Map<string, Text>();
  for (const it of pub.items.values()) {
    const a = it.dropEnemy ? arcByCode(it.dropEnemy) : undefined;
    if (a && !out.has(it.dropEnemy!)) out.set(it.dropEnemy!, a.name);
  }
  for (const it of pub.items.values()) {
    if (!it.dropEnemy || /^damaged\s/i.test(it.name.en)) continue;
    if (out.has(it.dropEnemy)) continue;
    const name: Text = { en: firstWord(it.name.en) };
    if (it.name.fr) name.fr = frEnemy(it.name.fr);
    out.set(it.dropEnemy, name);
  }
  for (const it of pub.items.values()) // only damaged parts left: their names still say the ARC
    if (it.dropEnemy && !out.has(it.dropEnemy)) out.set(it.dropEnemy, { en: it.name.en.replace(/^damaged\s+/i, "").split(/\s+/)[0]!, ...(it.name.fr ? { fr: frEnemy(it.name.fr) } : {}) });
  return out;
}

/** ARC listed for a common ARC material. */
const MAX_ARCS = 3;

export function whereOf(pub: PublicData, id: string, enemies = enemyNames(pub), user?: UserData, have = user ? haveMap(user) : new Map<string, number>()): ItemWhere | undefined {
  const it = pub.items.get(id);
  if (!it) return undefined;
  const w: ItemWhere = {};
  if (it.dropEnemy) {
    const e = enemies.get(it.dropEnemy);
    if (e) w.enemy = e;
    const a = arcByCode(it.dropEnemy);
    if (a) w.arc = { tough: a.tough, ...(a.weakness ? { weakness: a.weakness } : {}), maps: a.spawns.map((s) => s.map) };
  }
  // A material many ARC drop: the easiest ones.
  if (!w.enemy) {
    const by = arcsDropping(id);
    if (by.length) w.arcs = by.slice(0, MAX_ARCS).map((a) => a.name);
  }
  const zones = (it.foundIn ?? "").split(/\s*,\s*/).filter((z) => z && !((w.enemy || w.arcs) && /^arc$/i.test(z)));
  if (zones.length) w.zones = zones;
  if (it.vendors?.length)
    w.vendors = it.vendors.map((v) => {
      const o: NonNullable<ItemWhere["vendors"]>[number] = { trader: v.trader, cost: v.cost.map((c) => ({ ...ref(pub, c.itemId), qty: c.qty })) };
      if (v.limit !== undefined) o.limit = v.limit;
      if (v.refreshS !== undefined) o.refreshS = v.refreshS;
      if (v.level !== undefined) o.level = v.level;
      return o;
    });
  const craft = user ? craftOf(pub, user, have, id) : undefined;
  if (craft) w.craft = craft;
  return w.enemy || w.arcs || w.zones || w.vendors || w.craft ? w : undefined;
}

/** Names of the stations an item is crafted at that are not in the workshop list. */
const BENCHES: Record<string, Text> = {
  workbench: { en: "Workbench", fr: "Établi" },
  in_raid: { en: "In raid", fr: "En raid" },
};

/** Crafting an item: where, from which level, its materials, and how many the stash makes now. */
export function craftOf(pub: PublicData, user: UserData, have: Map<string, number>, id: string): CraftInfo | undefined {
  const c = pub.items.get(id)?.craft;
  if (!c) return undefined;
  const station = pub.hideout.find((s) => s.id === c.bench);
  const benchName = station?.name ?? BENCHES[c.bench] ?? { en: c.bench };
  const cost = c.cost.map((r) => ({ ...ref(pub, r.itemId), qty: r.qty, have: have.get(r.itemId) ?? 0 }));
  const info: CraftInfo = { bench: c.bench, benchName, level: c.level, qty: c.qty, cost, can: 0 };
  // A station with levels must be up to the recipe's (the workbench and in-raid crafting ask for none).
  const levelled = !!station && station.levels.length > 0;
  if (levelled && (user.stations.get(c.bench) ?? 0) < c.level) info.blocked = "bench";
  else if (c.blueprint && user.blueprintsLearned && !user.blueprintsLearned.has(id)) info.blocked = "blueprint";
  else {
    const n = Math.min(...cost.map((r) => Math.floor(r.have / r.qty)));
    if (n > 0) info.can = n * c.qty;
    else info.blocked = "items";
  }
  return info;
}

/** Items owned that upgrade (a weapon I into II…): every way each one upgrades, ready ones first. */
export function upgradeRows(pub: PublicData, user: UserData): UpgradeRow[] {
  const have = haveMap(user);
  const out: UpgradeRow[] = [];
  for (const [id, owned] of have) {
    for (const u of pub.items.get(id)?.upgrades ?? []) {
      const cost = u.cost.map((r) => ({ ...ref(pub, r.itemId), qty: r.qty, have: have.get(r.itemId) ?? 0 }));
      const requires = u.requires?.map((r) => ref(pub, r));
      const row: UpgradeRow = {
        from: ref(pub, id), to: ref(pub, u.to), owned, cost,
        ready: cost.every((r) => r.have >= r.qty) && (u.requires ?? []).every((r) => have.has(r)),
      };
      if (requires?.length) row.requires = requires;
      out.push(row);
    }
  }
  // Ready first, then the closest to ready (share of the cost on hand), then by name.
  const share = (r: UpgradeRow) => (r.cost.length ? r.cost.reduce((n, c) => n + Math.min(1, c.have / c.qty), 0) / r.cost.length : 1);
  return out.sort((a, b) => Number(b.ready) - Number(a.ready) || share(b) - share(a) || a.from.name.en.localeCompare(b.from.name.en));
}

// ---- Research, projects, stash ----

/**
 * Research Station entries. A perk is researched when its item is owned (ArcTracker lists it in the stash's overflow);
 * a blueprint when the account learned it (blueprints:read); designs are not told by ArcTracker.
 */
export function researchRows(pub: PublicData, user: UserData): ResearchRow[] {
  const have = haveMap(user);
  const quests = new Map(pub.quests.map((q) => [q.id, q]));
  const out: ResearchRow[] = [];
  for (const it of pub.items.values()) {
    const kind = researchKind(it);
    if (!kind) continue;
    const rs = it.research!;
    let state: ResearchRow["state"];
    if (kind === "perk") state = isResearched(user, have, it.id) ? "done" : rs.quest && !user.questsDone.has(rs.quest) ? "task" : "available";
    else if (kind === "blueprint") state = !user.blueprintsLearned ? "unknown" : user.blueprintsLearned.has(it.id) ? "done" : "available";
    else state = !user.researched ? "unknown" : user.researched.has(it.id) ? "done" : "available";
    const row: ResearchRow = {
      ...ref(pub, it.id), kind, level: rs.level, points: rs.points, state,
      cost: rs.cost.map((c) => ({ ...ref(pub, c.itemId), qty: c.qty, have: have.get(c.itemId) ?? 0 })),
    };
    const task = rs.quest ? quests.get(rs.quest) : undefined;
    if (task) {
      row.task = task.name;
      if (task.objectives[0]) row.taskGoal = task.objectives[0];
    }
    out.push(row);
  }
  // What can be researched first, then what waits for its task, what ArcTracker does not tell, what is done.
  return out.sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || a.level - b.level || a.name.en.localeCompare(b.name.en));
}
const STATE_RANK: Record<ResearchRow["state"], number> = { available: 0, task: 1, unknown: 2, done: 3 };

/** Projects running now, phase by phase: what each asks, what is handed in, what the stash holds. */
export function projectRows(pub: PublicData, user: UserData): ProjectRow[] {
  const have = haveMap(user);
  return pub.projects.map((pr) => {
    const done = user.projectPhasesDone.get(pr.id) ?? 0;
    const sub = user.projectSubmitted?.get(pr.id);
    return {
      id: pr.id, name: pr.name,
      phases: pr.phases.map((ph) => {
        const given = sub?.phase === ph.phase ? sub.items : undefined;
        const p: ProjectPhase = {
          phase: ph.phase, done: ph.phase <= done,
          items: ph.requirements.map((r) => ({
            ...ref(pub, r.itemId), need: r.qty,
            given: ph.phase <= done ? r.qty : Math.min(r.qty, given?.get(r.itemId) ?? 0), have: have.get(r.itemId) ?? 0,
          })),
          rewards: (ph.rewards ?? []).map((r) => ({ ...ref(pub, r.itemId), qty: r.qty })),
        };
        if (ph.name) p.name = ph.name;
        return p;
      }),
    };
  });
}

/** The stash as ArcTracker counts it: categories, items (by value), the loadout by slot. */
export function stashState(pub: PublicData, user: UserData): StashState {
  const info = user.stashInfo;
  const qty = new Map<string, number>();
  for (const e of [...user.stash, ...(user.overflow ?? [])]) qty.set(e.itemId, (qty.get(e.itemId) ?? 0) + e.qty);
  const items = [...qty].map(([id, q]) => ({ ...ref(pub, id), qty: q, cat: info?.catOf[id] ?? "misc", value: q * (pub.items.get(id)?.value ?? 0) }));
  const s: StashState = {
    categories: info?.categories ?? [],
    items: items.sort((a, b) => b.value - a.value || a.name.en.localeCompare(b.name.en)),
    loadout: (user.loadoutSlots ?? []).map((l) => ({ slot: l.slot, items: l.items.map((i) => ({ ...ref(pub, i.itemId), qty: i.qty })) })),
  };
  if (info?.used !== undefined) s.used = info.used;
  if (info?.max !== undefined) s.max = info.max;
  if (info?.value !== undefined) s.value = info.value;
  return s;
}

/** Totals over every raid given, and the last `seriesLen` raids for the chart (oldest first). */
export function raidSummary(rounds: RaidRow[], total?: number, seriesLen = 40): RaidSummary {
  const withProfit = rounds.filter((r) => r.profit !== undefined);
  const withValue = rounds.filter((r) => r.value !== undefined);
  const profit = withProfit.reduce((n, r) => n + r.profit!, 0);
  const value = withValue.reduce((n, r) => n + r.value!, 0);
  const perMap: Record<string, number> = {};
  for (const r of rounds) perMap[r.map] = (perMap[r.map] ?? 0) + 1;
  const last = [...rounds].sort((a, b) => b.at - a.at).slice(0, seriesLen).reverse();
  const s: RaidSummary = {
    count: rounds.length, profit, avgProfit: withProfit.length ? Math.round(profit / withProfit.length) : 0, withProfit: withProfit.length,
    value, avgValue: withValue.length ? Math.round(value / withValue.length) : 0, withValue: withValue.length, perMap,
    series: { profit: last.map((r) => r.profit ?? 0), value: last.map((r) => r.value ?? 0), xp: last.map((r) => r.xp ?? 0) },
  };
  if (total !== undefined) s.total = total;
  return s;
}

/** The totals ARC Tracker's overlay shows (every raid it knows, its own logs too) over ours; the chart stays ours. */
export function withLocalRaids(s: RaidSummary, l: LocalRaids | undefined): RaidSummary {
  if (!l || l.count <= 0) return s;
  const out: RaidSummary = { ...s, count: l.count, total: l.count, perMap: Object.keys(l.perMap).length ? l.perMap : s.perMap };
  if (l.profit !== undefined && l.profitRaids) {
    out.profit = l.profit;
    out.withProfit = l.profitRaids;
    out.avgProfit = Math.round(l.profit / l.profitRaids);
  }
  if (l.value !== undefined && l.valueRaids) {
    out.value = l.value;
    out.withValue = l.valueRaids;
    out.avgValue = Math.round(l.value / l.valueRaids);
  }
  return out;
}

// ---- Needed items: the four sorts of the page ----

export type NeedSort = "soonest" | "most" | "name" | "rarity";

/** Quests before the workshop before projects, when two needs are as near. */
const KIND_RANK: Record<NeedReason["kind"], number> = { tracked: 0, quest: 1, workshop: 2, project: 3, research: 4 };
/** ArcTracker's rarities, lowest first. */
const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"];

/** 0 (common) to 4 (legendary); -1 when unknown. */
export const rarityRank = (r: string | undefined) => RARITIES.indexOf((r ?? "").toLowerCase());

/** How many are still to find. */
export const missing = (n: NeededItem) => Math.max(0, n.need - n.have);
/** Share still to find (0 = all there, 1 = none). */
const missingShare = (n: NeededItem) => (n.need > 0 ? missing(n) / n.need : 0);
/** The nearest need of the item: its smallest step, then its first kind at that step. */
function nearest(n: NeededItem): [number, number] {
  let step = Infinity;
  let kind = 9;
  for (const r of n.reasons) {
    if (r.step < step || (r.step === step && KIND_RANK[r.kind] < kind)) {
      step = r.step;
      kind = KIND_RANK[r.kind];
    }
  }
  return [step, kind];
}

/**
 * Sorts needed items (a new array).
 * - soonest: nearest need first (step: next quest / level / phase before later ones), then quest, workshop, project,
 *   then the item closest to done (smallest share still to find), then name.
 * - most: most still to find first. - name: by `nameOf` (the Edge's language). - rarity: legendary first, unknown last.
 */
export function sortNeeded(list: NeededItem[], sort: NeedSort, nameOf: (n: NeededItem) => string = (n) => n.name.en): NeededItem[] {
  const byName = (a: NeededItem, b: NeededItem) => nameOf(a).localeCompare(nameOf(b));
  let cmp: (a: NeededItem, b: NeededItem) => number;
  switch (sort) {
    case "soonest":
      cmp = (a, b) => {
        const [sa, ka] = nearest(a);
        const [sb, kb] = nearest(b);
        return sa - sb || ka - kb || missingShare(a) - missingShare(b) || byName(a, b);
      };
      break;
    case "most":
      cmp = (a, b) => missing(b) - missing(a) || byName(a, b);
      break;
    case "name":
      cmp = byName;
      break;
    case "rarity":
      cmp = (a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || byName(a, b);
      break;
  }
  return [...list].sort(cmp);
}

function newestRaid(raids: RaidRow[]): RaidRow | undefined {
  let best: RaidRow | undefined;
  for (const r of raids) if (!best || r.at > best.at) best = r;
  return best;
}

export function popupsBetween(prev: FlareState | undefined, next: FlareState): FlarePopup[] {
  if (!prev) return [];
  const out: FlarePopup[] = [];
  const before = new Map(prev.quests.map((q) => [q.id, q]));
  for (const q of next.quests) {
    const p = before.get(q.id);
    if (!p) continue;
    if (q.done > p.done) {
      out.push({
        key: `quest-step:${q.id}:${q.done}`, kind: "quest-step",
        text: { en: `${q.name.en}: ${q.done}/${q.total}`, fr: `${q.name.fr ?? q.name.en} : ${q.done}/${q.total}` },
      });
    }
    if (q.ready && !p.ready) {
      out.push({
        key: `quest-ready:${q.id}`, kind: "quest-ready",
        text: { en: `${q.name.en}: ready to turn in`, fr: `${q.name.fr ?? q.name.en} : prête à rendre` },
      });
    }
  }
  const lv = new Map(prev.stations.map((s) => [s.id, s.level]));
  for (const s of next.stations) {
    const p = lv.get(s.id);
    if (p !== undefined && s.level > p) {
      out.push({
        key: `station:${s.id}:${s.level}`, kind: "station",
        text: { en: `${s.name.en} level ${s.level}`, fr: `${s.name.fr ?? s.name.en} niveau ${s.level}` },
      });
    }
  }
  const was = newestRaid(prev.raids);
  const now = newestRaid(next.raids);
  if (now && now.id !== was?.id) {
    // The slug goes along so the Edge names the map in its language (the text is only a fallback).
    const where = now.mapLabel ?? now.map;
    out.push({
      key: `raid:${now.id}`, kind: "raid", map: now.map, ...(now.mapLabel ? { mapLabel: now.mapLabel } : {}),
      text: { en: `New raid on ${where}`, fr: `Nouveau raid sur ${where}` },
    });
  }
  return out;
}
