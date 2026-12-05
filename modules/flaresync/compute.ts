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
  for (const e of [...user.stash, ...user.loadout]) have.set(e.itemId, (have.get(e.itemId) ?? 0) + e.qty);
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

  for (const q of pub.quests) {
    if (user.questsDone.has(q.id)) continue;
    for (const r of q.requiredItemIds) add(r, { kind: "quest", label: q.name });
  }
  for (const st of pub.hideout) {
    const cur = user.stations.get(st.id) ?? 0;
    for (const lv of st.levels) {
      if (lv.level <= cur) continue;
      const label: Text = { en: `${st.name.en} ${lv.level}`, ...(st.name.fr !== undefined ? { fr: `${st.name.fr} ${lv.level}` } : {}) };
      for (const r of lv.requirements) add(r, { kind: "workshop", label });
    }
  }
  for (const pr of pub.projects) {
    const done = user.projectPhasesDone.get(pr.id) ?? 0;
    for (const ph of pr.phases) {
      if (ph.phase <= done) continue;
      const label: Text = { en: `${pr.name.en} ${ph.phase}`, ...(pr.name.fr !== undefined ? { fr: `${pr.name.fr} ${ph.phase}` } : {}) };
      for (const r of ph.requirements) add(r, { kind: "project", label });
    }
  }

  const needed: NeededItem[] = [];
  const owned: NeededItem[] = [];
  for (const n of byId.values()) (n.need <= n.have ? owned : needed).push(n);
  return { needed, owned };
}

export function verdicts(pub: PublicData, user: UserData, needed: NeededItem[]): Verdict[] {
  const stillNeeded = new Set(needed.filter((n) => n.need > n.have).map((n) => n.id));
  const qty = haveMap(user);
  const out: Verdict[] = [];
  for (const [id, q] of qty) {
    const it = pub.items.get(id);
    if (!it || q <= 0) continue; // unknown item: nothing to price, skip
    let materials = 0;
    for (const [mat, n] of Object.entries(it.recyclesInto ?? {})) materials += n * (pub.items.get(mat)?.value ?? 0);
    const kind: Verdict["kind"] = stillNeeded.has(id) ? "keep" : it.value >= materials ? "sell" : "recycle";
    out.push({ ...ref(pub, id), kind, qty: q, sell: it.value, materials, stackValue: q * it.value });
  }
  return out.sort((a, b) => b.stackValue - a.stackValue);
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
    out.push({
      key: `raid:${now.id}`, kind: "raid", map: now.map,
      text: { en: `New raid on ${now.map}`, fr: `Nouveau raid sur ${now.map}` },
    });
  }
  return out;
}
