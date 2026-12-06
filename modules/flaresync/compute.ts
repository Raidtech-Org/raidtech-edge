// FlareSync: pure computations on normalized public + user data.

import { FLARE_ID } from "./types.ts";
import type {
  FlarePopup, FlareState, ItemRef, NeedReason, NeededItem, PublicData, RaidRow, Requirement, Text, UserData, Verdict,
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

  const known = new Set(pub.quests.map((q) => q.id));
  for (const q of pub.quests) {
    if (user.questsDone.has(q.id)) continue;
    // Open now (every known earlier quest done): next; else still locked behind others.
    const open = (q.previous ?? []).every((p) => user.questsDone.has(p) || !known.has(p));
    for (const r of q.requiredItemIds) add(r, { kind: "quest", label: q.name, step: open ? 1 : 2 });
  }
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
  for (const n of byId.values()) n.reasons.sort((a, b) => a.step - b.step || KIND_RANK[a.kind] - KIND_RANK[b.kind]);

  const needed: NeededItem[] = [];
  const owned: NeededItem[] = [];
  for (const n of byId.values()) (n.need <= n.have ? owned : needed).push(n);
  return { needed, owned };
}

/**
 * Sell, recycle or keep each stash item. `needs` is neededItems()' result: an item any open quest, workshop level or
 * project phase still asks for is kept, whether the stash already covers it (owned) or not (needed). What the stash
 * holds beyond every remaining need is told as `spare`.
 */
export function verdicts(pub: PublicData, user: UserData, needs: { needed: NeededItem[]; owned: NeededItem[] }): Verdict[] {
  const required = new Map<string, number>();
  for (const n of [...needs.needed, ...needs.owned]) if (n.need > 0) required.set(n.id, n.need);
  const qty = haveMap(user);
  const out: Verdict[] = [];
  for (const [id, q] of qty) {
    const it = pub.items.get(id);
    if (!it || q <= 0) continue; // unknown item: nothing to price, skip
    let materials = 0;
    for (const [mat, n] of Object.entries(it.recyclesInto ?? {})) materials += n * (pub.items.get(mat)?.value ?? 0);
    const need = required.get(id);
    const kind: Verdict["kind"] = need !== undefined ? "keep" : it.value >= materials ? "sell" : "recycle";
    // A stack is worth what its verdict gets for it: recycling yields its materials, the rest its sell price.
    const v: Verdict = { ...ref(pub, id), kind, qty: q, sell: it.value, materials, stackValue: q * (kind === "recycle" ? materials : it.value) };
    if (need !== undefined && q > need) v.spare = q - need;
    out.push(v);
  }
  return out.sort((a, b) => b.stackValue - a.stackValue);
}

// ---- Needed items: the four sorts of the page ----

export type NeedSort = "soonest" | "most" | "name" | "rarity";

/** Quests before the workshop before projects, when two needs are as near. */
const KIND_RANK: Record<NeedReason["kind"], number> = { quest: 0, workshop: 1, project: 2 };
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
