import assert from "node:assert/strict";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createApi, parseKeys, ApiError } from "../../../modules/flaresync/api.ts";
import { itemRef, neededItems, popupsBetween, projectRows, raidSummary, rarityRank, researchRows, sortNeeded, stashState, upgradeRows, withLocal, withLocalRaids } from "../../../modules/flaresync/compute.ts";
import { readLocal } from "../../../modules/flaresync/local.ts";
import createFlareSyncModule, { mergeRounds } from "../../../modules/flaresync/hub.ts";
import { toPublicData, toUserData } from "../../../modules/flaresync/normalize.ts";
import { createPopupQueue } from "../../../modules/flaresync/popupQueue.ts";
import type { FlarePopup, FlareState, NeededItem, NeedReason, PublicData, PubItem, RaidRow, UserData } from "../../../modules/flaresync/types.ts";
import type { ModuleContext } from "../src/module.ts";
import { silentLogger } from "../src/log.ts";

const item = (id: string, value: number, recyclesInto?: Record<string, number>): PubItem =>
  ({ id, name: { en: id.toUpperCase(), fr: `${id}-fr` }, value, recyclesInto });

function pub(): PublicData {
  const items = new Map<string, PubItem>([
    ["fabric", item("fabric", 50)],
    ["bolt", item("bolt", 20)],
    ["gem", item("gem", 5500, { shard: 2 })],
    ["shard", item("shard", 1375)],
    ["scrap", item("scrap", 100, { plate: 1 })],
    ["plate", item("plate", 400)],
  ]);
  return {
    items,
    quests: [
      { id: "q1", name: { en: "Cloth" }, trader: "Shani", xp: 100, objectives: [{ en: "a" }, { en: "b" }], requiredItemIds: [{ itemId: "fabric", qty: 30 }], rewards: [] },
      { id: "q2", name: { en: "Done" }, trader: "Celeste", xp: 50, objectives: [{ en: "c" }], requiredItemIds: [{ itemId: "bolt", qty: 5 }], rewards: [] },
    ],
    hideout: [{
      id: "st1", name: { en: "Workbench" },
      levels: [
        { level: 1, requirements: [{ itemId: "bolt", qty: 1 }] },
        { level: 2, requirements: [{ itemId: "bolt", qty: 4 }] },
        { level: 3, requirements: [{ itemId: "bolt", qty: 6 }, { itemId: "plate", qty: 2 }] },
      ],
    }],
    projects: [],
  };
}

function user(over: Partial<UserData> = {}): UserData {
  return {
    stash: [{ itemId: "fabric", qty: 12 }],
    loadout: [{ itemId: "fabric", qty: 3 }],
    questsDone: new Set(["q2"]),
    questProgress: new Map(),
    stations: new Map([["st1", 1]]),
    projectPhasesDone: new Map(),
    rounds: [],
    ...over,
  };
}

test("neededItems: quest quantity with stash + loadout", () => {
  const { needed } = neededItems(pub(), user());
  const fabric = needed.find((n) => n.id === "fabric")!;
  assert.equal(fabric.need, 30);
  assert.equal(fabric.have, 15);
  assert.equal(fabric.reasons.length, 1);
  assert.equal(fabric.reasons[0]!.kind, "quest");
  assert.equal(fabric.reasons[0]!.qty, 30);
});

test("neededItems: station lists every level above the current one", () => {
  const { needed } = neededItems(pub(), user());
  const bolt = needed.find((n) => n.id === "bolt")!;
  assert.equal(bolt.need, 10); // levels 2 and 3, not level 1, not done quest q2
  assert.deepEqual(bolt.reasons.map((r) => r.kind), ["workshop", "workshop"]);
  assert.equal(needed.find((n) => n.id === "plate")!.need, 2);
});

test("neededItems: a done quest contributes nothing", () => {
  const { needed, owned } = neededItems(pub(), user());
  const bolt = needed.find((n) => n.id === "bolt")!;
  assert.ok(!bolt.reasons.some((r) => r.kind === "quest"));
  assert.ok(![...needed, ...owned].some((n) => n.reasons.some((r) => r.label.en === "Done")));
});

test("neededItems: need <= have goes to owned", () => {
  const { needed, owned } = neededItems(pub(), user({ stash: [{ itemId: "fabric", qty: 27 }] }));
  assert.ok(!needed.some((n) => n.id === "fabric"));
  assert.equal(owned.find((n) => n.id === "fabric")!.have, 30);
});

test("neededItems: project phases not done, unknown id keeps fallback name", () => {
  const p = pub();
  p.projects = [{ id: "pr", name: { en: "Expedition" }, phases: [{ phase: 1, requirements: [{ itemId: "bolt", qty: 1 }] }, { phase: 2, requirements: [{ itemId: "mystery", qty: 3 }] }] }];
  const { needed } = neededItems(p, user({ projectPhasesDone: new Map([["pr", 1]]) }));
  const m = needed.find((n) => n.id === "mystery")!;
  assert.equal(m.name.en, "mystery");
  assert.equal(m.need, 3);
  assert.equal(m.reasons[0]!.kind, "project");
});

test("neededItems: a weapon perk adds its cost once its task is done or in progress; not before it starts", () => {
  const p = pub();
  p.quests.push({ id: "q3", name: { en: "Later" }, trader: "Research Station", xp: 0, objectives: [], requiredItemIds: [], rewards: [], previous: ["q1"] });
  p.items.set("perk_d", { ...item("perk_d", 0), type: "Research", research: { level: 2, points: 600, cost: [{ itemId: "plate", qty: 9 }], quest: "q3" } });
  p.items.set("perk_a", { ...item("perk_a", 0), type: "Research", research: { level: 1, points: 300, cost: [{ itemId: "gem", qty: 2 }], quest: "q2" } });
  p.items.set("perk_b", { ...item("perk_b", 0), type: "Research", research: { level: 2, points: 600, cost: [{ itemId: "shard", qty: 5 }], quest: "q1" } });
  p.items.set("perk_c", { ...item("perk_c", 0), type: "Research", research: { level: 1, points: 300, cost: [{ itemId: "scrap", qty: 1 }], quest: "q2" } });
  const { needed } = neededItems(p, user({ overflow: [{ itemId: "perk_c", qty: 1 }] })); // perk_c researched
  const gem = needed.find((n) => n.id === "gem")!;
  assert.deepEqual(gem.reasons.map((r) => [r.kind, r.label.en, r.step]), [["research", "PERK_A", 1]]);
  // q1, its task, is in progress: wanted after what is researchable now.
  assert.deepEqual(needed.find((n) => n.id === "shard")!.reasons.map((r) => [r.kind, r.step]), [["research", 2]]);
  assert.ok(!needed.find((n) => n.id === "plate")!.reasons.some((r) => r.kind === "research")); // q3 not started
  assert.ok(!needed.some((n) => n.id === "scrap"));
});

test("neededItems: where to find: the ARC named after its parts, kinds of places, traders", () => {
  const p = pub();
  p.items.set("queen_reactor", { ...item("queen_reactor", 0), name: { en: "Queen Reactor", fr: "Réacteur de Reine" }, dropEnemy: "Peppermint", foundIn: "ARC" });
  p.items.set("rocketeer_driver", { ...item("rocketeer_driver", 0), name: { en: "Rocketeer Driver", fr: "Pilote d'Artificier" }, dropEnemy: "Rocketeer" });
  p.items.set("damaged_rocketeer_driver", { ...item("damaged_rocketeer_driver", 0), name: { en: "Damaged Rocketeer Driver", fr: "Pilote d'Artificier endommagé" }, dropEnemy: "Rocketeer" });
  p.items.get("fabric")!.foundIn = "Residential, Commercial";
  p.items.get("fabric")!.vendors = [{ trader: "Celeste", cost: [{ itemId: "coins", qty: 300 }] }];
  p.quests[0]!.requiredItemIds.push({ itemId: "queen_reactor", qty: 1 }, { itemId: "damaged_rocketeer_driver", qty: 1 });
  const { needed } = neededItems(p, user());
  const queen = needed.find((n) => n.id === "queen_reactor")!.where!;
  assert.deepEqual(queen.enemy, { en: "Queen", fr: "Reine" });
  assert.equal(queen.zones, undefined); // "ARC" said by the enemy
  assert.equal(queen.arc!.tough, "boss");
  assert.deepEqual(needed.find((n) => n.id === "damaged_rocketeer_driver")!.where!.enemy, { en: "Rocketeer", fr: "Artificier" });
  const fabric = needed.find((n) => n.id === "fabric")!.where!;
  assert.deepEqual(fabric.zones, ["Residential", "Commercial"]);
  assert.equal(fabric.vendors![0]!.trader, "Celeste");
  assert.deepEqual(fabric.vendors![0]!.cost.map((c) => [c.id, c.qty]), [["coins", 300]]);
  assert.equal(needed.find((n) => n.id === "bolt")!.where, undefined);
});

test("neededItems: an ARC the data does not know is named after its parts; a common ARC material lists the easiest ARC", () => {
  const p = pub();
  p.items.set("gizmo_driver", { ...item("gizmo_driver", 0), name: { en: "Gizmo Driver", fr: "Pilote de Gadget" }, dropEnemy: "Gecko" });
  p.items.set("arc_alloy", { ...item("arc_alloy", 0), foundIn: "ARC" });
  p.quests[0]!.requiredItemIds.push({ itemId: "gizmo_driver", qty: 1 }, { itemId: "arc_alloy", qty: 4 });
  const { needed } = neededItems(p, user());
  const sk = needed.find((n) => n.id === "gizmo_driver")!.where!;
  assert.deepEqual(sk.enemy, { en: "Gizmo", fr: "Gadget" });
  assert.equal(sk.arc, undefined);
  const alloy = needed.find((n) => n.id === "arc_alloy")!.where!;
  assert.equal(alloy.arcs!.length, 3);
  assert.equal(alloy.arcs![0]!.en, "Tick"); // the least tough
  assert.equal(alloy.zones, undefined);
});

test("neededItems: slots and kilos of what is left to find; traders' limits", () => {
  const p = pub();
  Object.assign(p.items.get("fabric")!, { stack: 10, weight: 0.25, vendors: [{ trader: "Celeste", cost: [{ itemId: "coins", qty: 300 }], limit: 3, refreshS: 86400, level: 7 }] });
  const fabric = neededItems(p, user()).needed.find((n) => n.id === "fabric")!; // 30 asked, 15 owned
  assert.equal(fabric.slots, 2);
  assert.equal(fabric.weight, 3.8);
  assert.deepEqual(fabric.where!.vendors![0], { trader: "Celeste", cost: [{ id: "coins", name: { en: "coins" }, qty: 300 }], limit: 3, refreshS: 86400, level: 7 });
  assert.equal(neededItems(p, user()).needed.find((n) => n.id === "bolt")!.slots, undefined); // no stack size known
});

test("craft: how many the stash makes, or what blocks it (station level, blueprint, materials)", () => {
  const p = pub();
  p.hideout.push({ id: "weapon_bench", name: { en: "Gunsmith", fr: "Armurier" }, levels: [{ level: 1, requirements: [] }, { level: 2, requirements: [] }] });
  p.items.get("plate")!.craft = { bench: "weapon_bench", level: 2, cost: [{ itemId: "fabric", qty: 5 }], qty: 1 };
  p.items.get("bolt")!.craft = { bench: "workbench", level: 0, cost: [{ itemId: "fabric", qty: 4 }], qty: 5, blueprint: true };
  const where = (u: UserData, id: string) => neededItems(p, u).needed.find((n) => n.id === id)!.where!.craft!;
  // plate: the Gunsmith is at 0 (needs 2)
  assert.equal(where(user(), "plate").blocked, "bench");
  assert.equal(where(user(), "plate").benchName.fr, "Armurier");
  // at level 2: 15 fabric / 5 → 3
  const c = where(user({ stations: new Map([["st1", 1], ["weapon_bench", 2]]) }), "plate");
  assert.equal(c.can, 3);
  assert.equal(c.blocked, undefined);
  // bolt: workbench needs no level; ×5 per craft; a blueprint not learned blocks it, unknown blueprints do not
  assert.equal(where(user(), "bolt").can, 15);
  assert.equal(where(user({ blueprintsLearned: new Set() }), "bolt").blocked, "blueprint");
  assert.equal(where(user({ stash: [], loadout: [] }), "bolt").blocked, "items");
});

test("upgradeRows: owned items that upgrade, ready first, with what each costs and what it asks first", () => {
  const p = pub();
  p.items.set("gun_i", { ...item("gun_i", 0), upgrades: [{ to: "gun_ii", cost: [{ itemId: "fabric", qty: 10 }] }] });
  p.items.set("gun_ii", item("gun_ii", 0));
  p.items.set("axe_i", { ...item("axe_i", 0), upgrades: [{ to: "axe_ii", cost: [{ itemId: "gem", qty: 1 }], requires: ["shard"] }] });
  p.items.set("axe_ii", item("axe_ii", 0));
  p.items.set("bow_i", { ...item("bow_i", 0), upgrades: [{ to: "bow_ii", cost: [{ itemId: "bolt", qty: 1 }] }] }); // not owned
  const rows = upgradeRows(p, user({ stash: [{ itemId: "fabric", qty: 12 }, { itemId: "axe_i", qty: 1 }, { itemId: "gem", qty: 1 }], loadout: [{ itemId: "gun_i", qty: 1 }] }));
  assert.deepEqual(rows.map((r) => [r.from.id, r.to.id, r.ready]), [["gun_i", "gun_ii", true], ["axe_i", "axe_ii", false]]);
  assert.deepEqual(rows[1]!.requires!.map((r) => r.id), ["shard"]);
  assert.deepEqual(rows[0]!.cost.map((c) => [c.id, c.qty, c.have]), [["fabric", 10, 12]]);
});

test("toPublicData: stack, weight, recipe, upgrades and traders' limits", () => {
  const pubd = toPublicData({
    items: { items: [
      { id: "anvil_i", name: { en: "Anvil I" }, value: 1, stackSize: 1, weightKg: 5, recipe: { hand_drill: 3 }, craftBench: "weapon_bench", stationLevelRequired: 1, blueprintLocked: true, upgrades: { to: "anvil_ii", cost: { heavy_gun_parts: 1 } } },
      { id: "anvil_amp", name: { en: "Anvil Amp" }, value: 1, upgrades: [{ to: "x", cost: { a: 3 }, requires: [{ itemId: "b" }] }], vendors: [{ trader: "Tian Wen", cost: { coins: 1920 }, requiredLevel: 7, limit: 5, refreshSeconds: 86400 }] },
      { id: "ammo", name: { en: "Ammo" }, value: 1, recipe: { metal: 1 }, craftBench: "workbench", craftQuantity: 25 },
    ] },
    quests: {}, hideout: {}, projects: {},
  });
  const a = pubd.items.get("anvil_i")!;
  assert.equal(a.stack, 1);
  assert.equal(a.weight, 5);
  assert.deepEqual(a.craft, { bench: "weapon_bench", level: 1, cost: [{ itemId: "hand_drill", qty: 3 }], qty: 1, blueprint: true });
  assert.deepEqual(a.upgrades, [{ to: "anvil_ii", cost: [{ itemId: "heavy_gun_parts", qty: 1 }] }]);
  assert.deepEqual(pubd.items.get("anvil_amp")!.upgrades, [{ to: "x", cost: [{ itemId: "a", qty: 3 }], requires: ["b"] }]);
  assert.deepEqual(pubd.items.get("anvil_amp")!.vendors, [{ trader: "Tian Wen", cost: [{ itemId: "coins", qty: 1920 }], limit: 5, refreshS: 86400, level: 7 }]);
  assert.deepEqual(pubd.items.get("ammo")!.craft, { bench: "workbench", level: 0, cost: [{ itemId: "metal", qty: 1 }], qty: 25 });
});

test("researchRows: perks by stash and task, blueprints by learned (unknown without the scope), designs unknown", () => {
  const p = pub();
  p.quests.push({ id: "task1", name: { en: "Burst Cycles" }, trader: "Research Station", xp: 0, objectives: [{ en: "Deal 500 damage" }], requiredItemIds: [], rewards: [], research: true });
  p.items.set("perk_done", { ...item("perk_done", 0), type: "Research", research: { level: 1, points: 300, cost: [{ itemId: "gem", qty: 2 }], quest: "q2" } });
  p.items.set("perk_task", { ...item("perk_task", 0), type: "Research", research: { level: 2, points: 600, cost: [], quest: "task1" } });
  p.items.set("anvil_blueprint", { ...item("anvil_blueprint", 0), type: "Blueprint", research: { level: 3, points: 900, cost: [{ itemId: "fabric", qty: 4 }] } });
  p.items.set("lamp_design", { ...item("lamp_design", 0), type: "Design", research: { level: 1, points: 100, cost: [] } });
  const u = user({ overflow: [{ itemId: "perk_done", qty: 1 }], stash: [{ itemId: "gem", qty: 1 }] });
  const rows = researchRows(p, u);
  const by = new Map(rows.map((r) => [r.id, r]));
  assert.deepEqual(rows.map((r) => r.id), ["perk_task", "lamp_design", "anvil_blueprint", "perk_done"]); // by state, then level
  assert.equal(by.get("perk_done")!.state, "done");
  assert.equal(by.get("perk_done")!.cost[0]!.have, 1);
  assert.equal(by.get("perk_task")!.state, "task");
  assert.deepEqual(by.get("perk_task")!.task, { en: "Burst Cycles" });
  assert.deepEqual(by.get("perk_task")!.taskGoal, { en: "Deal 500 damage" });
  assert.equal(by.get("anvil_blueprint")!.kind, "blueprint");
  assert.equal(by.get("anvil_blueprint")!.state, "unknown");
  assert.equal(by.get("lamp_design")!.kind, "design");
  assert.equal(researchRows(p, { ...u, blueprintsLearned: new Set(["anvil_blueprint"]) }).find((r) => r.id === "anvil_blueprint")!.state, "done");
  assert.equal(researchRows(p, { ...u, blueprintsLearned: new Set() }).find((r) => r.id === "anvil_blueprint")!.state, "available");
});

test("projectRows: done phases full, the current one with what is handed in, rewards", () => {
  const p = pub();
  p.projects = [{ id: "pr", name: { en: "Expedition" }, phases: [
    { phase: 1, name: { en: "Hull" }, requirements: [{ itemId: "bolt", qty: 5 }] },
    { phase: 2, requirements: [{ itemId: "fabric", qty: 40 }], rewards: [{ itemId: "gem", qty: 1 }] },
  ] }];
  const u = user({ projectPhasesDone: new Map([["pr", 1]]), projectSubmitted: new Map([["pr", { phase: 2, items: new Map([["fabric", 10]]) }]]) });
  const [pr] = projectRows(p, u);
  assert.deepEqual(pr!.phases.map((ph) => [ph.phase, ph.done, ph.name?.en]), [[1, true, "Hull"], [2, false, undefined]]);
  assert.deepEqual(pr!.phases[0]!.items.map((i) => [i.id, i.need, i.given]), [["bolt", 5, 5]]);
  assert.deepEqual(pr!.phases[1]!.items.map((i) => [i.id, i.need, i.given, i.have]), [["fabric", 40, 10, 15]]);
  assert.deepEqual(pr!.phases[1]!.rewards.map((r) => [r.id, r.qty]), [["gem", 1]]);
});

test("stashState: ArcTracker's figures and categories, items by value, the loadout by slot", () => {
  const p = pub();
  const u = user({
    stash: [{ itemId: "gem", qty: 1 }, { itemId: "fabric", qty: 3 }], overflow: [{ itemId: "gem", qty: 1 }],
    stashInfo: { value: 12345, used: 2, max: 280, categories: [{ key: "misc", stacks: 2, value: 12345 }], catOf: { gem: "craftingMaterials" } },
    loadoutSlots: [{ slot: "weapons", items: [{ itemId: "plate", qty: 1 }] }],
  });
  const s = stashState(p, u);
  assert.equal(s.value, 12345);
  assert.equal(s.max, 280);
  assert.deepEqual(s.items.map((i) => [i.id, i.qty, i.cat, i.value]), [["gem", 2, "craftingMaterials", 11000], ["fabric", 3, "misc", 150]]);
  assert.deepEqual(s.loadout.map((l) => [l.slot, l.items[0]!.id]), [["weapons", "plate"]]);
});

test("raidSummary: totals over every raid, averages over the raids that tell, the last raids for the chart", () => {
  const r = (id: string, at: number, profit?: number, value?: number): RaidRow =>
    ({ id, map: at % 2 ? "dam" : "spaceport", at, outcome: "extracted", loot: [], ...(profit !== undefined ? { profit } : {}), ...(value !== undefined ? { value } : {}), xp: at });
  const s = raidSummary([r("a", 1, 100, 1000), r("b", 2, -50), r("c", 3, undefined, 3000)], 1640, 2);
  assert.equal(s.count, 3);
  assert.equal(s.total, 1640);
  assert.equal(s.profit, 50);
  assert.equal(s.avgProfit, 25);
  assert.equal(s.value, 4000);
  assert.equal(s.avgValue, 2000);
  assert.deepEqual(s.perMap, { dam: 2, spaceport: 1 });
  assert.deepEqual(s.series, { profit: [-50, 0], value: [0, 3000], xp: [2, 3] });
});

test("mergeRounds: one row per id, newest first, loot kept on the newest 50 only", () => {
  const raid = (i: number): RaidRow => ({ id: `r${i}`, map: "dam", at: i, outcome: "died", loot: [{ id: "gem", name: { en: "gem" }, qty: 1 }] });
  const old = Array.from({ length: 60 }, (_, i) => raid(i));
  const merged = mergeRounds(old.slice(0, 40), [...old.slice(30), { ...raid(5), outcome: "extracted" }]);
  assert.equal(merged.length, 60);
  assert.equal(merged[0]!.id, "r59");
  assert.equal(merged.find((x) => x.id === "r5")!.outcome, "extracted");
  assert.equal(merged.filter((x) => x.loot.length).length, 50);
});

test("neededItems: step = how far the need is (next level 1, later levels 2+); a locked quest asks nothing yet", () => {
  const p = pub();
  p.quests.push({ id: "q3", name: { en: "Later" }, trader: "T", xp: 0, objectives: [], requiredItemIds: [{ itemId: "plate", qty: 1 }], rewards: [], previous: ["q1"] });
  p.projects = [{ id: "pr", name: { en: "Expedition" }, phases: [{ phase: 1, requirements: [] }, { phase: 2, requirements: [{ itemId: "gem", qty: 1 }] }, { phase: 3, requirements: [{ itemId: "gem", qty: 2 }] }] }];
  const { needed } = neededItems(p, user({ projectPhasesDone: new Map([["pr", 1]]) }));
  const bolt = needed.find((n) => n.id === "bolt")!; // station at 1: level 2 is next, level 3 after
  assert.deepEqual(bolt.reasons.map((r) => [r.label.en, r.step]), [["Workbench 2", 1], ["Workbench 3", 2]]);
  assert.equal(needed.find((n) => n.id === "fabric")!.reasons[0]!.step, 1); // q1 open
  // plate: Workbench 3 (step 2); q3, locked behind q1, not counted
  assert.deepEqual(needed.find((n) => n.id === "plate")!.reasons.map((r) => [r.kind, r.step]), [["workshop", 2]]);
  assert.deepEqual(needed.find((n) => n.id === "gem")!.reasons.map((r) => r.step), [1, 2]);
});

const ni = (id: string, need: number, have: number, reasons: [NeedReason["kind"], number][], rarity?: string): NeededItem => ({
  id, name: { en: id }, need, have, reasons: reasons.map(([kind, step]) => ({ kind, step, qty: 1, label: { en: id } })), ...(rarity ? { rarity } : {}),
});

test("sortNeeded soonest: nearest step first, then quest/workshop/project, then closest to done", () => {
  const list = [
    ni("far-level", 1, 0, [["workshop", 4]]),
    ni("next-level", 10, 0, [["workshop", 1]]),
    ni("next-quest", 10, 0, [["quest", 1]]),
    ni("next-quest-half", 10, 5, [["quest", 1]]),
    ni("phase2", 1, 0, [["project", 2]]),
    ni("level2", 1, 0, [["workshop", 2]]),
  ];
  assert.deepEqual(sortNeeded(list, "soonest").map((n) => n.id), ["next-quest-half", "next-quest", "next-level", "level2", "phase2", "far-level"]);
  // 1 of 20 missing is closer to done than 1 of 1
  assert.deepEqual(sortNeeded([ni("a", 1, 0, [["quest", 1]]), ni("b", 20, 19, [["quest", 1]])], "soonest").map((n) => n.id), ["b", "a"]);
  assert.equal(list[0]!.id, "far-level"); // the input is not changed
});

test("sortNeeded most, name, rarity (unknown rarity last)", () => {
  const list = [ni("b", 5, 1, [["quest", 1]], "Rare"), ni("a", 9, 0, [["quest", 1]], "common"), ni("c", 2, 0, [["quest", 1]]), ni("d", 3, 0, [["quest", 1]], "Legendary")];
  assert.deepEqual(sortNeeded(list, "most").map((n) => n.id), ["a", "b", "d", "c"]);
  assert.deepEqual(sortNeeded(list, "name").map((n) => n.id), ["a", "b", "c", "d"]);
  assert.deepEqual(sortNeeded(list, "name", (n) => ({ a: "z", b: "y", c: "x", d: "w" })[n.id]!).map((n) => n.id), ["d", "c", "b", "a"]);
  assert.deepEqual(sortNeeded(list, "rarity").map((n) => n.id), ["d", "b", "a", "c"]);
  assert.equal(rarityRank("Epic"), 3);
  assert.equal(rarityRank(undefined), -1);
});

function state(over: Partial<FlareState> = {}): FlareState {
  return {
    setup: "ok", needed: [], owned: [], completedQuests: 0, raids: [], popups: [],
    quests: [{ id: "q1", name: { en: "Cloth" }, trader: "Shani", done: 0, total: 2, xp: 0, ready: false, steps: [], rewards: [] }],
    stations: [{ id: "st1", name: { en: "Workbench" }, level: 2, max: 3 }],
    ...over,
  };
}

test("popupsBetween: nothing on the first state", () => {
  assert.deepEqual(popupsBetween(undefined, state()), []);
});

test("popupsBetween: quest step, ready, station and raid", () => {
  const prev = state();
  const q = (done: number, ready = false) => [{ ...prev.quests[0]!, done, ready }];
  const step = popupsBetween(prev, state({ quests: q(1) }));
  assert.equal(step.length, 1);
  assert.equal(step[0]!.kind, "quest-step");
  const ready = popupsBetween(prev, state({ quests: q(2, true) }));
  assert.deepEqual(ready.map((p) => p.kind).sort(), ["quest-ready", "quest-step"]);
  const st = popupsBetween(prev, state({ stations: [{ id: "st1", name: { en: "Workbench" }, level: 3, max: 3 }] }));
  assert.equal(st.length, 1);
  assert.equal(st[0]!.kind, "station");
  const raid = { id: "r1", map: "dam", at: 1, outcome: "extracted" as const, loot: [] };
  const r = popupsBetween(prev, state({ raids: [raid] }));
  assert.equal(r.length, 1);
  assert.equal(r[0]!.kind, "raid");
  assert.equal(r[0]!.map, "dam"); // the Edge names the map from the slug
  assert.deepEqual(popupsBetween(state({ raids: [raid] }), state({ raids: [raid] })), []);
});

// ---------------------------------------------------------------------------
// Task 6: images, normalizers, API client, hub module (fake fetch, no network)
// ---------------------------------------------------------------------------

test("itemRef: picture goes through the hub, none for unknown or picture-less items", () => {
  const p = pub();
  p.items.set("pic", { ...item("pic", 10), image: "https://cdn.arctracker.io/items/v2/pic.png" });
  assert.equal(itemRef(p, "pic").img, "/m/flaresync/img/pic");
  assert.equal(itemRef(p, "fabric").img, undefined);
  assert.equal(itemRef(p, "nope").img, undefined);
  const { needed } = neededItems({ ...p, quests: [{ id: "q", name: { en: "Q" }, trader: "T", xp: 0, objectives: [], requiredItemIds: [{ itemId: "pic", qty: 1 }], rewards: [] }] }, user({ questsDone: new Set() }));
  assert.equal(needed.find((n) => n.id === "pic")!.img, "/m/flaresync/img/pic");
});

// Synthetic public answers, shaped like https://arctracker.io/api/{items,quests,hideout,projects} (Dec 2026).
const ml = (en: string, fr?: string) => ({ en, ...(fr ? { fr } : {}), de: `${en}-de` });
const T0 = Date.parse("2026-12-05T12:00:00Z");
const PUBLIC = {
  "/api/items": {
    version: "1", items: [
      { id: "fabric", name: ml("Fabric", "Tissu"), rarity: "Common", value: 50, imageFilename: "https://cdn.arctracker.io/items/v2/fabric.png" },
      { id: "gem", name: ml("Gem"), rarity: "Rare", value: 5500, recyclesInto: { shard: 2 }, imageFilename: "https://evil.example.com/gem.png" },
      { id: "shard", name: ml("Shard"), rarity: "Uncommon", value: 1375 },
      { id: "old_books", name: ml("Old Books", "Vieux livres"), rarity: "Common", questItem: true, imageFilename: "https://cdn.arctracker.io/items/v2/old_books.png" },
      { id: "broken", name: 42 },
      "garbage",
    ],
  },
  "/api/quests": {
    quests: {
      q_a: { id: "q_a", slug: "quest-a", name: ml("Quest A", "Quête A"), trader: "Shani", map: ["dam_battleground"], xp: 500, objectives: [ml("one"), ml("two")], requiredItemIds: [{ itemId: "old_books", quantity: 1, questItem: true }, { itemId: "fabric", quantity: 5 }], rewardItemIds: [{ itemId: "gem", quantity: 1 }], previousQuestIds: [] },
      q_b: { id: "q_b", slug: "quest-b", name: ml("Quest B"), trader: "Celeste", xp: 100, objectives: [ml("x")], requiredItemIds: [], rewardItemIds: [], previousQuestIds: ["q_a"] },
      q_bad: { name: ml("no id") },
    },
  },
  "/api/hideout": {
    hideoutModules: {
      workbench: { id: "workbench", name: ml("Workbench"), maxLevel: 0, levels: [] },
      med_station: { id: "med_station", name: ml("Medical Lab", "Labo médical"), maxLevel: 2, levels: [{ level: 1, requirementItemIds: [{ itemId: "fabric", quantity: 10 }] }, { level: 2, requirementItemIds: [{ itemId: "shard", quantity: 2 }] }] },
    },
  },
  "/api/projects": {
    projects: {
      live: { id: "live", disabled: false, name: ml("Live"), startDate: T0 / 1000 - 86400, endDate: T0 / 1000 + 86400, phases: [{ phase: 1, requirementItemIds: [{ itemId: "fabric", quantity: 3, rewardItemIds: [] }] }, { phase: 2, requirementCategories: [{ category: "x", valueRequired: 5 }], requirementItemIds: [] }] },
      over: { id: "over", disabled: false, name: ml("Over"), startDate: 1, endDate: T0 / 1000 - 10, phases: [{ phase: 1, requirementItemIds: [{ itemId: "fabric", quantity: 99 }] }] },
      off: { id: "off", disabled: true, name: ml("Off"), phases: [{ phase: 1, requirementItemIds: [{ itemId: "fabric", quantity: 99 }] }] },
    },
  },
} as const;

test("toPublicData: real shapes, bad entries skipped, only cdn.arctracker.io pictures", () => {
  const p = toPublicData({ items: PUBLIC["/api/items"], quests: PUBLIC["/api/quests"], hideout: PUBLIC["/api/hideout"], projects: PUBLIC["/api/projects"] });
  assert.equal(p.items.size, 4);
  assert.deepEqual(p.items.get("fabric")!.name, { en: "Fabric", fr: "Tissu" });
  assert.equal(p.items.get("fabric")!.image, "https://cdn.arctracker.io/items/v2/fabric.png");
  assert.equal(p.items.get("gem")!.image, undefined);
  assert.deepEqual(p.items.get("gem")!.recyclesInto, { shard: 2 });
  assert.equal(p.items.get("old_books")!.value, 0);
  assert.deepEqual(p.quests.map((q) => q.id), ["q_a", "q_b"]);
  const qa = p.quests[0]!;
  assert.equal(qa.map, "dam_battleground");
  assert.equal(qa.slug, "quest-a");
  assert.deepEqual(qa.requiredItemIds, [{ itemId: "old_books", qty: 1 }, { itemId: "fabric", qty: 5 }]);
  assert.deepEqual(qa.rewards, [{ itemId: "gem", qty: 1 }]);
  assert.deepEqual(p.quests[1]!.previous, ["q_a"]);
  assert.deepEqual(p.hideout.map((s) => s.id), ["med_station"]);
  assert.deepEqual(p.projects.map((x) => x.id), ["live", "over"]);
  assert.equal(p.projects[0]!.startsAt, T0 - 86400_000);
  // Quest items are in /api/items: their names show, not their ids.
  const { needed } = neededItems(p, user({ stash: [], loadout: [], questsDone: new Set(), stations: new Map() }));
  assert.equal(needed.find((n) => n.id === "old_books")!.name.fr, "Vieux livres");
  assert.deepEqual(toPublicData({ items: null, quests: "x", hideout: 3, projects: undefined }).items.size, 0);
});

test("toUserData: documented shapes, slugs, unknown ids kept, odd shapes skipped", () => {
  const p = toPublicData({ items: PUBLIC["/api/items"], quests: PUBLIC["/api/quests"], hideout: PUBLIC["/api/hideout"], projects: PUBLIC["/api/projects"] });
  const warnings: string[] = [];
  const { user: u, profile } = toUserData({
    profile: { username: "Raider", level: 42 },
    stash: { items: [{ itemId: "fabric", quantity: 7, slot: 1 }, { item: { id: "gem" }, quantity: 2 }, { itemId: "mystery_thing", quantity: 3 }, { nope: true }] },
    loadout: { slots: { backpack: { itemId: "fabric", quantity: 1 }, weapon: { itemId: "gem", attachments: [{ itemId: "shard" }] } } },
    quests: { quests: [{ questId: "quest-a", completed: false, completedObjectives: 1 }, { id: "q_b", status: "completed" }] },
    hideout: { modules: [{ moduleId: "med_station", level: 1 }] },
    projects: { projects: [{ projectId: "live", completedPhases: [1] }] },
    rounds: { rounds: [{ id: "r1", map: "dam-battleground", endedAt: "2026-12-05T11:00:00Z", outcome: "died", killedBy: { name: "Bastion" }, kills: { arc: 2, players: 1 }, damage: 300, xp: 900, profit: -1200, loot: [{ itemId: "fabric", quantity: 4 }] }, { roundId: 7, outcome: "survived", startedAt: 1764930000 }] },
  }, p, (m) => warnings.push(m));
  assert.deepEqual(profile, { name: "Raider", level: 42 });
  assert.deepEqual(u.stash, [{ itemId: "fabric", qty: 7 }, { itemId: "gem", qty: 2 }, { itemId: "mystery_thing", qty: 3 }]);
  assert.deepEqual(u.loadout.map((e) => e.itemId).sort(), ["fabric", "gem", "shard"]);
  assert.equal(u.questProgress.get("q_a"), 1);
  assert.ok(u.questsDone.has("q_b") && !u.questsDone.has("q_a"));
  assert.equal(u.stations.get("med_station"), 1);
  assert.equal(u.projectPhasesDone.get("live"), 1);
  const r1 = u.rounds.find((r) => r.id === "r1")!;
  assert.equal(r1.outcome, "died");
  assert.equal(r1.killedBy, "Bastion");
  assert.equal(r1.kills, 3);
  assert.equal(r1.at, Date.parse("2026-12-05T11:00:00Z"));
  assert.deepEqual(r1.loot[0], { id: "fabric", name: { en: "Fabric", fr: "Tissu" }, rarity: "Common", img: "/m/flaresync/img/fabric", qty: 4 });
  const r7 = u.rounds.find((r) => r.id === "7")!;
  assert.equal(r7.outcome, "extracted");
  assert.equal(r7.at, 1764930000_000);
  assert.equal(warnings.length, 0, warnings.join("; "));
  // Nothing usable: no throw, empty data, a warning naming the section.
  const odd = toUserData({ profile: 5, stash: { weird: { deep: 1 } }, loadout: "x", quests: [null, 3], hideout: null, projects: undefined, rounds: { rounds: "no" } }, p, (m) => warnings.push(m));
  assert.equal(odd.user.stash.length, 0);
  assert.equal(odd.profile, undefined);
  assert.ok(warnings.some((w) => w.includes("stash")));
});

// The real /api/v2/user/* shapes (December 2026), with made-up values: each endpoint's `data`.
const SYNCED = "2026-12-05T11:30:00.000Z";
const REAL_USER = {
  profile: { userId: "u-000", username: "Tester", playerLevel: 3, memberSince: "2026-01-01T00:00:00.000Z", isSubscribed: false },
  stash: {
    items: [
      { itemId: "fabric", name: "Fabric", quantity: 4, slotIndex: 0, category: 8, durabilityPercent: null, attachments: [] },
      { itemId: "gem", name: "Gem", quantity: 1, slotIndex: 1, category: 9, durabilityPercent: null, attachments: [] },
    ],
    currencies: { credits: null, cred: null, raiderTokens: null, xp: null },
    slots: { used: 2, max: 10 },
    pagination: { page: 1, perPage: 500, total: 2, totalPages: 1 },
    syncedAt: SYNCED, value: 5700, categories: [{ category: 8, key: "craftingMaterials", stacks: 1, value: 200 }, { category: 9, key: "misc", stacks: 1, value: 5500 }],
    overflow: [{ itemId: "fabric", name: "Fabric", quantity: 6 }],
    source: "app",
  },
  loadout: {
    loadout: {
      augment: { itemId: "shard", name: "Shard", quantity: 1, slotIndex: 0 }, shield: null, weapon1: null,
      weapon2: { itemId: "gem", name: "Gem", quantity: 1, slotIndex: 0 },
      backpack: [{ itemId: "fabric", name: "Fabric", quantity: 1, slotIndex: 0 }], quickItems: [], safePocket: [],
      augmentedSlots: [], slotCounts: { backpack: 4 }, other: [],
    },
    syncedAt: "2026-12-05T11:00:00.000Z", changedAt: "2026-12-05T10:00:00.000Z", value: 900, source: "app",
  },
  quests: {
    quests: [
      { id: "q_a", name: "Quest A", trader: "Shani", completed: true },
      { id: "q_b", name: "Quest B", trader: "Celeste", completed: false },
    ],
    summary: { total: 2, completed: 1, incomplete: 1 },
  },
  hideout: { modules: [{ id: "med_station", name: "Medical Lab", currentLevel: 1, maxLevel: 2 }], summary: { total: 1 } },
  projects: {
    projects: [{
      id: "live", name: "Live", completedPhases: 0, totalPhases: 2, fullyCompleted: false,
      phases: [
        { phase: 1, name: "One", completed: false, requirements: [{ itemId: "fabric", required: 3, submitted: 2 }] },
        { phase: 2, name: "Two", completed: false, categoryRequirements: [{ category: "x", required: 5, submitted: 0 }] },
      ],
    }],
    summary: { totalProjects: 1, fullyCompletedProjects: 0, incompleteProjects: 1 },
  },
  rounds: {
    rounds: [
      {
        id: "rid-2", roundId: "round-2", map: "the-spaceport", mapName: "Spaceport", outcome: "died", durationMs: 754_000,
        valueBroughtIn: 3000, valueExtracted: 0, netValue: -3000, kills: 3, arcKills: 2, playerKills: 1, playerDowns: 0,
        damage: 410, score: 120, isLegacy: false, roundEndedAt: "2026-12-05T11:00:00.000Z", roundEndedAtPrecision: "halfhour",
        seasonNumber: 1, syncedAt: "2026-12-05T11:20:00.000Z",
        lootedItems: { items: [{ itemId: "fabric", quantity: 2 }, { itemId: "gem", qty: 1 }, { name: "no id" }], screenshotUrl: null, totalValue: 5600, status: "done" },
      },
      {
        id: "rid-1", roundId: "round-1", map: "pendola-pass", mapName: "Pendola Pass", outcome: "extracted", durationMs: 1_500_000,
        valueBroughtIn: 1000, valueExtracted: 9000, netValue: 8000, kills: 0, arcKills: 0, playerKills: 0, playerDowns: 0,
        damage: 0, score: 50, isLegacy: false, roundEndedAt: "2026-12-04T20:30:00.000Z", roundEndedAtPrecision: "halfhour",
        seasonNumber: 1, syncedAt: "2026-12-04T21:00:00.000Z", lootedItems: [],
      },
    ],
    pagination: { total: 2, limit: 50, offset: 0 },
  },
  blueprints: { blueprints: [{ id: "gem_blueprint", name: "Gem", learned: true }, { id: "bolt_blueprint", name: "Bolt", learned: false }], summary: {} },
};

test("toUserData: the real user shapes (synthetic values)", () => {
  const p = toPublicData({ items: PUBLIC["/api/items"], quests: PUBLIC["/api/quests"], hideout: PUBLIC["/api/hideout"], projects: PUBLIC["/api/projects"] });
  const warnings: string[] = [];
  const { user: u, profile } = toUserData(structuredClone(REAL_USER), p, (m) => warnings.push(m));
  assert.equal(warnings.length, 0, warnings.join("; "));
  assert.deepEqual(profile, { name: "Tester", level: 3 });
  // Quests: `completed: true` by `id`.
  assert.deepEqual([...u.questsDone], ["q_a"]);
  // Stash slots, overflow apart, loadout gear.
  assert.deepEqual(u.stash, [{ itemId: "fabric", qty: 4 }, { itemId: "gem", qty: 1 }]);
  assert.deepEqual(u.overflow, [{ itemId: "fabric", qty: 6 }]);
  assert.deepEqual(u.loadout.map((e) => e.itemId).sort(), ["fabric", "gem", "shard"]);
  assert.equal(u.stations.get("med_station"), 1);
  // Projects: phase 1 under way, 2 of its 3 fabric handed in.
  assert.equal(u.projectPhasesDone.get("live"), 0);
  assert.deepEqual(u.projectSubmitted?.get("live"), { phase: 1, items: new Map([["fabric", 2]]) });
  // The newest syncedAt of stash, loadout and rounds.
  assert.equal(u.syncedAt, Date.parse(SYNCED));
  // Rounds.
  const r2 = u.rounds.find((r) => r.id === "rid-2")!;
  assert.equal(r2.at, Date.parse("2026-12-05T11:00:00.000Z"));
  assert.equal(r2.map, "the-spaceport");
  assert.equal(r2.mapLabel, "Spaceport");
  assert.equal(r2.outcome, "died");
  assert.equal(r2.durationS, 754);
  assert.equal(r2.profit, -3000);
  assert.equal(r2.value, 0);
  assert.deepEqual([r2.kills, r2.arcKills, r2.playerKills, r2.damage], [3, 2, 1, 410]);
  assert.deepEqual(r2.loot.map((l) => [l.id, l.qty]), [["fabric", 2], ["gem", 1]]);
  const r1 = u.rounds.find((r) => r.id === "rid-1")!;
  assert.equal(r1.outcome, "extracted");
  assert.equal(r1.profit, 8000);
  assert.equal(r1.value, 9000);
  assert.deepEqual(r1.loot, []);
  assert.equal(r2.xp, 120); // ArcTracker's score
  assert.equal(u.roundsTotal, 2);
  assert.deepEqual(u.stashInfo, { value: 5700, used: 2, max: 10, categories: [{ key: "craftingMaterials", stacks: 1, value: 200 }, { key: "misc", stacks: 1, value: 5500 }], catOf: { fabric: "craftingMaterials", gem: "misc" } });
  assert.deepEqual(u.loadoutSlots, [{ slot: "equipment", items: [{ itemId: "shard", qty: 1 }] }, { slot: "weapons", items: [{ itemId: "gem", qty: 1 }] }, { slot: "backpack", items: [{ itemId: "fabric", qty: 1 }] }]);
  assert.deepEqual([...u.blueprintsLearned!], ["gem_blueprint"]);
  // ArcTracker's level 1 means it does not know the level: none shown.
  assert.deepEqual(toUserData({ profile: { username: "Tester", playerLevel: 1 } }, p).profile, { name: "Tester" });

  // What it means for the pages: q_a's 1 old book and 5 fabric are no longer needed; the project's phase 1 asks
  // for 1 more fabric (3 - 2 handed in); 4 + 6 overflow + 1 loadout fabric owned.
  const live = { ...p, projects: p.projects.filter((x) => x.id === "live") };
  const { needed, owned } = neededItems(live, u);
  assert.ok(![...needed, ...owned].some((n) => n.id === "old_books"));
  const fabric = [...needed, ...owned].find((n) => n.id === "fabric")!;
  assert.deepEqual(fabric.reasons.map((r) => [r.label.en, r.qty]), [["Live 1", 1]]);
  assert.equal(fabric.have, 11);
});

test("neededItems: what is handed in for the current project phase only", () => {
  const p = pub();
  p.projects = [{ id: "pr", name: { en: "Exp" }, phases: [
    { phase: 1, requirements: [{ itemId: "bolt", qty: 9 }] },
    { phase: 2, requirements: [{ itemId: "bolt", qty: 4 }, { itemId: "plate", qty: 2 }] },
    { phase: 3, requirements: [{ itemId: "plate", qty: 5 }] },
  ] }];
  const u = user({ stations: new Map([["st1", 3]]), projectPhasesDone: new Map([["pr", 1]]), projectSubmitted: new Map([["pr", { phase: 2, items: new Map([["bolt", 4], ["plate", 1]]) }]]) });
  const all = [...neededItems(p, u).needed, ...neededItems(p, u).owned];
  assert.ok(!all.some((n) => n.id === "bolt"), "phase 2's bolts all handed in, phase 1 done");
  const plate = all.find((n) => n.id === "plate")!;
  assert.deepEqual(plate.reasons.map((r) => [r.label.en, r.qty]), [["Exp 2", 1], ["Exp 3", 5]]);
  // Submissions told for a phase already done change nothing.
  const stale = user({ stations: new Map([["st1", 3]]), projectPhasesDone: new Map([["pr", 1]]), projectSubmitted: new Map([["pr", { phase: 1, items: new Map([["plate", 5]]) }]]) });
  assert.equal(neededItems(p, stale).needed.find((n) => n.id === "plate")!.need, 7);
});

test("popupsBetween: a raid pop-up's fallback text uses the API's map name", () => {
  const raid = { id: "r1", map: "the-spaceport", mapLabel: "Spaceport", at: 1, outcome: "died" as const, loot: [] };
  const [r] = popupsBetween(state(), state({ raids: [raid] }));
  assert.equal(r!.map, "the-spaceport");
  assert.equal(r!.mapLabel, "Spaceport");
  assert.equal(r!.text.en, "New raid on Spaceport");
});

test("parseKeys: trims quotes, detects swaps, wrong prefixes and bad JSON", () => {
  const ok = parseKeys('{"appKey":" \\"arc_k1_x\\" ","userKey":"arc_u1_y"}');
  assert.equal(ok.setup, "ok");
  assert.deepEqual(ok.keys, { appKey: "arc_k1_x", userKey: "arc_u1_y" });
  const swapped = parseKeys('{"appKey":"arc_u1_y","userKey":"arc_k1_x"}');
  assert.equal(swapped.setup, "keys-invalid");
  assert.match(swapped.detail!.en, /swap/i);
  const prefix = parseKeys('{"appKey":"abc","userKey":"arc_u1_y"}');
  assert.equal(prefix.setup, "keys-invalid");
  assert.match(prefix.detail!.en, /arc_k1_/);
  assert.equal(parseKeys("{nope").setup, "keys-invalid");
  assert.equal(parseKeys("[1]").setup, "keys-invalid");
  assert.equal(parseKeys('{"appKey":"","userKey":""}').setup, "keys-missing");
  assert.equal(parseKeys('\uFEFF{"appKey":"arc_k1_a","userKey":" "}').setup, "keys-missing");
  assert.equal(parseKeys("").setup, "keys-missing");
});

const KEYS = { appKey: "arc_k1_app", userKey: "arc_u1_user" };
const env = (data: unknown, init: ResponseInit = {}) => Response.json({ data, meta: { requestId: "req_1" } }, init);
const errBody = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { code, message }, meta: {} }, { status, headers });

test("api: user calls send both headers, public calls send neither", async () => {
  const seen: Headers[] = [];
  const api = createApi({ fetch: (async (_u: unknown, init?: RequestInit) => { seen.push(new Headers(init?.headers)); return env({ ok: 1 }); }) as typeof fetch, keys: () => KEYS, now: () => T0 });
  assert.deepEqual(await api.getUser("/api/v2/user/profile"), { data: { ok: 1 }, meta: { requestId: "req_1" } });
  await api.getPublic("/api/items");
  assert.equal(seen[0]!.get("x-app-key"), "arc_k1_app");
  assert.equal(seen[0]!.get("authorization"), "Bearer arc_u1_user");
  assert.equal(seen[1]!.get("x-app-key"), null);
  assert.equal(seen[1]!.get("authorization"), null);
});

test("api: 401 / 403 / 404 / 429 / unreachable", async () => {
  let answer: () => Response | Promise<Response> = () => env({});
  let calls = 0;
  let t = T0;
  const api = createApi({ fetch: (async () => { calls++; return answer(); }) as typeof fetch, keys: () => KEYS, now: () => t });
  const kind = async (p: Promise<unknown>) => { try { await p; return "none"; } catch (e) { return e instanceof ApiError ? e : String(e); } };
  answer = () => errBody(401, "UNAUTHORIZED", "Missing or invalid API key(s)");
  assert.equal(((await kind(api.getUser("/x"))) as ApiError).kind, "user-key-rejected");
  answer = () => errBody(401, "INVALID_APP_KEY", "Invalid app key");
  assert.equal(((await kind(api.getUser("/x"))) as ApiError).kind, "app-key-rejected");
  answer = () => errBody(403, "INSUFFICIENT_SCOPE", "This key needs the stash:read scope");
  const scope = (await kind(api.getUser("/x"))) as ApiError;
  assert.equal(scope.kind, "scope-missing");
  assert.deepEqual(scope.scopes, ["stash:read"]);
  answer = () => errBody(404, "NOT_FOUND", "No data");
  assert.equal(await api.getUser("/x"), null);
  answer = () => Promise.reject(new TypeError("fetch failed"));
  assert.equal(((await kind(api.getUser("/x"))) as ApiError).kind, "unreachable");
  answer = () => errBody(429, "RATE_LIMITED", "Rate limit exceeded", { "X-RateLimit-Reset": String(Math.floor((T0 + 600_000) / 1000)) });
  const limited = (await kind(api.getUser("/x"))) as ApiError;
  assert.equal(limited.kind, "rate-limited");
  assert.equal(api.retryAt(), T0 + 600_000);
  t = T0 + 60_000;
  const before = calls;
  assert.equal(((await kind(api.getUser("/x"))) as ApiError).kind, "rate-limited");
  assert.equal(calls, before, "no request while rate limited");
  t = T0 + 601_000;
  answer = () => env({}, { headers: { "X-RateLimit-Remaining": "0", "Retry-After": "120" } });
  assert.ok(await api.getUser("/x"));
  assert.equal(api.retryAt(), t + 120_000, "remaining 0: wait before the next one");
});

// ---- hub module ----

interface Fake { fetch: typeof fetch; calls: { path: string; headers: Headers; redirect?: RequestRedirect }[]; routes: Map<string, (u: URL) => Response | Promise<Response>> }

function fakeArc(): Fake {
  const routes = new Map<string, (u: URL) => Response | Promise<Response>>();
  for (const [p, body] of Object.entries(PUBLIC)) routes.set(p, () => Response.json(body));
  routes.set("/api/v2/user/profile", () => env({ username: "Raider", level: 12 }));
  routes.set("/api/v2/user/stash", () => env({ items: [{ itemId: "fabric", quantity: 2 }, { itemId: "gem", quantity: 1 }] }, {}));
  routes.set("/api/v2/user/loadout", () => env({ items: [] }));
  routes.set("/api/v2/user/quests", () => env({ quests: [{ questId: "q_a", completedObjectives: 2 }] }));
  routes.set("/api/v2/user/hideout", () => env({ modules: [{ moduleId: "med_station", level: 1 }] }));
  routes.set("/api/v2/user/projects", () => env({ projects: [] }));
  routes.set("/api/v2/user/rounds", () => env({ rounds: [{ id: "r1", map: "dam-battleground", endedAt: T0 - 3600_000, outcome: "extracted", profit: 1000, value: 5000 }] }));
  routes.set("/items/v2/fabric.png", () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "Content-Type": "image/png" } }));
  const calls: Fake["calls"] = [];
  const f = (async (input: unknown, init?: RequestInit) => {
    const u = new URL(String(input));
    calls.push({ path: u.pathname, headers: new Headers(init?.headers), ...(init?.redirect ? { redirect: init.redirect } : {}) });
    const r = routes.get(u.pathname);
    return r ? r(u) : new Response("", { status: 404 });
  }) as typeof fetch;
  return { fetch: f, calls, routes };
}

function setupHub(opts: { keys?: string | null; files?: Record<string, string>; arc?: Fake; localDb?: string } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-flaresync-"));
  if (opts.keys !== null) fs.writeFileSync(path.join(dir, "keys.json"), opts.keys ?? JSON.stringify(KEYS));
  for (const [n, c] of Object.entries(opts.files ?? {})) fs.writeFileSync(path.join(dir, n), c);
  const arc = opts.arc ?? fakeArc();
  const clock = { t: T0 };
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const opened: string[] = [];
  const events: { event: string; payload: FlareState }[] = [];
  const mod = createFlareSyncModule({
    fetch: arc.fetch,
    now: () => clock.t,
    openFile: (f) => opened.push(f),
    timers: {
      set: (fn, ms) => { const h = { fn, ms, cleared: false }; timers.push(h); return h; },
      clear: (h) => { if (h) (h as { cleared: boolean }).cleared = true; },
    },
    watch: false,
    localDb: opts.localDb ?? null,
  });
  const logs: string[] = [];
  const record = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  const log = { ...silentLogger, info: record, warn: record, error: record };
  const ctx: ModuleContext = { log, dir, broadcast: (event, payload) => events.push({ event, payload: structuredClone(payload) as FlareState }), clientCount: () => 1 };
  return { mod, dir, arc, clock, timers, opened, events, ctx, logs, start: async () => { await mod.start?.(ctx); await mod.idle(); } };
}

const userCalls = (arc: Fake) => arc.calls.filter((c) => c.path.startsWith("/api/v2/user/"));
const st = async (h: ReturnType<typeof setupHub>) => (await h.mod.handle("state", null)) as FlareState;

test("hub: the whole raid history, a few older pages per refresh, kept in rounds.json", async () => {
  const arc = fakeArc();
  const TOTAL = 450;
  arc.routes.set("/api/v2/user/rounds", (u) => {
    const limit = Number(u.searchParams.get("limit"));
    const offset = Number(u.searchParams.get("offset") ?? 0);
    const rounds = [];
    for (let i = offset; i < Math.min(TOTAL, offset + limit); i++)
      rounds.push({ id: `r${i}`, map: i % 2 ? "dam-battleground" : "the-spaceport", roundEndedAt: new Date(T0 - (i + 1) * 60_000).toISOString(), outcome: "extracted", netValue: 10, valueExtracted: 100, score: 5 });
    return env({ rounds, pagination: { total: TOTAL, limit, offset } });
  });
  const h = setupHub({ arc });
  await h.start();
  const s = await st(h);
  const offsets = userCalls(arc).filter((c) => c.path.endsWith("/rounds")).length;
  assert.equal(offsets, 1 + 3); // the newest 50, then 3 pages of 200
  assert.equal(s.raids.length, 50);
  assert.equal(s.raidSummary!.count, TOTAL);
  assert.equal(s.raidSummary!.total, TOTAL);
  assert.equal(s.raidSummary!.profit, TOTAL * 10);
  assert.equal(s.raidSummary!.value, TOTAL * 100);
  assert.deepEqual(s.raidSummary!.perMap, { "the-spaceport": 225, "dam-battleground": 225 });
  const saved = JSON.parse(fs.readFileSync(path.join(h.dir, "rounds.json"), "utf8"));
  assert.equal(saved.rounds.length, TOTAL);
  // A new run starts from rounds.json: nothing older is asked again.
  const h2 = setupHub({ arc, files: { "rounds.json": JSON.stringify(saved) } });
  const before = userCalls(arc).length;
  await h2.start();
  assert.equal(userCalls(arc).slice(before).filter((c) => c.path.endsWith("/rounds")).length, 1);
  assert.equal((await st(h2)).raidSummary!.count, TOTAL);
});

test("hub: a key without blueprints:read still works (the Research page tells less)", async () => {
  const arc = fakeArc();
  arc.routes.set("/api/v2/user/blueprints", () => errBody(403, "INSUFFICIENT_SCOPE", "This key needs the blueprints:read scope"));
  const h = setupHub({ arc });
  await h.start();
  const s = await st(h);
  assert.equal(s.setup, "ok");
  assert.equal(s.missingScopes, undefined);
});

test("hub: a full refresh builds the state with at most 9 user requests", async () => {
  const h = setupHub();
  await h.start();
  const s = await st(h);
  assert.equal(s.setup, "ok");
  assert.equal(s.error, undefined);
  assert.ok(userCalls(h.arc).length <= 9 && userCalls(h.arc).length >= 8, `user requests: ${userCalls(h.arc).length}`);
  for (const c of userCalls(h.arc)) {
    assert.equal(c.headers.get("x-app-key"), "arc_k1_app");
    assert.equal(c.headers.get("authorization"), "Bearer arc_u1_user");
  }
  for (const c of h.arc.calls.filter((c) => !c.path.startsWith("/api/v2/"))) assert.equal(c.headers.get("authorization"), null);
  assert.deepEqual(s.profile, { name: "Raider", level: 12 });
  assert.equal(s.fetchedAt, T0);
  // q_a: 2/2 objectives, not done → ready; q_b locked behind q_a.
  assert.deepEqual(s.quests.map((q) => [q.id, q.ready]), [["q_a", true]]);
  assert.equal(s.counters!.ready, 1);
  assert.deepEqual(s.stations.map((x) => [x.id, x.level, x.max]), [["med_station", 1, 2]]);
  assert.equal(s.raids[0]!.id, "r1");
  assert.equal(s.raidSummary!.profit, 1000);
  // live project counts (3 fabric), the ended one doesn't (99).
  const fabric = s.needed.find((n) => n.id === "fabric")!;
  assert.equal(fabric.need, 5 + 3);
  assert.equal(fabric.img, "/m/flaresync/img/fabric");
  assert.equal(s.counters!.stashValue, 2 * 50 + 5500);
  assert.deepEqual(s.popups, []);
  assert.ok(fs.existsSync(path.join(h.dir, "state.json")));
  assert.ok(fs.existsSync(path.join(h.dir, "public.json")));
  assert.ok(h.events.some((e) => e.event === "state" && e.payload.setup === "ok"));
  // Public data cached: a second refresh does not ask for it again.
  h.clock.t += 5 * 60_000;
  const before = h.arc.calls.filter((c) => c.path === "/api/items").length;
  await h.mod.handle("refresh", null);
  assert.equal(h.arc.calls.filter((c) => c.path === "/api/items").length, before);
  await h.mod.stop?.();
});

test("hub: bad keys.json (missing, invalid JSON, empty fields) never calls ArcTracker", async () => {
  for (const [keys, setup] of [[null, "keys-missing"], ["{oops", "keys-invalid"], ['{"appKey":"","userKey":""}', "keys-missing"], ['{"appKey":"arc_u1_a","userKey":"arc_k1_b"}', "keys-invalid"]] as const) {
    const h = setupHub({ keys });
    await h.start();
    const s = await st(h);
    assert.equal(s.setup, setup, String(keys));
    assert.equal(userCalls(h.arc).length, 0);
    await h.mod.stop?.();
  }
});

test("hub: open-keys creates keys.json from the template and opens it; saved keys switch to ok", async () => {
  const h = setupHub({ keys: null });
  await h.start();
  assert.equal(await h.mod.handle("open-keys", null), null);
  const file = path.join(h.dir, "keys.json");
  assert.deepEqual(h.opened, [file]);
  const tpl = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(tpl.appKey, "");
  assert.equal(tpl.userKey, "");
  assert.equal((await st(h)).setup, "keys-missing");
  // Opening again does not overwrite what the user typed.
  fs.writeFileSync(file, JSON.stringify(KEYS));
  await h.mod.handle("open-keys", null);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).appKey, "arc_k1_app");
  const s = (await h.mod.handle("refresh", null)) as FlareState;
  assert.equal(s.setup, "ok");
  assert.ok(s.profile);
  await h.mod.stop?.();
});

test("hub: 401 → user-key-rejected, 403 with a scope → scope-missing", async () => {
  const arc = fakeArc();
  arc.routes.set("/api/v2/user/profile", () => errBody(401, "UNAUTHORIZED", "Missing or invalid API key(s)"));
  const h = setupHub({ arc });
  await h.start();
  assert.equal((await st(h)).setup, "user-key-rejected");
  assert.equal(userCalls(arc).length, 1, "stops at the first 401");
  await h.mod.stop?.();

  const arc2 = fakeArc();
  arc2.routes.set("/api/v2/user/stash", () => errBody(403, "FORBIDDEN", "Insufficient scope: stash:read required"));
  arc2.routes.set("/api/v2/user/rounds", () => errBody(403, "FORBIDDEN", "Insufficient scope"));
  const h2 = setupHub({ arc: arc2 });
  await h2.start();
  const s = await st(h2);
  assert.equal(s.setup, "scope-missing");
  assert.deepEqual(s.missingScopes, ["stash:read", "rounds:read"]);
  await h2.mod.stop?.();
});

test("hub: 429 keeps the last state, then no request until X-RateLimit-Reset", async () => {
  const h = setupHub();
  await h.start();
  const good = await st(h);
  h.arc.routes.set("/api/v2/user/profile", () => errBody(429, "RATE_LIMITED", "Rate limit exceeded", { "X-RateLimit-Reset": String(Math.floor((h.clock.t + 10 * 60_000) / 1000)) }));
  h.clock.t += 3 * 60_000;
  const limitedAt = h.clock.t;
  const s = (await h.mod.handle("refresh", null)) as FlareState;
  assert.equal(s.setup, "ok");
  assert.ok(s.error);
  assert.equal(s.retryAt, Math.floor((limitedAt + 10 * 60_000) / 1000) * 1000);
  assert.deepEqual(s.quests, good.quests, "last good data kept");
  h.clock.t += 60_000;
  const before = h.arc.calls.length;
  await assert.rejects(() => Promise.resolve(h.mod.handle("refresh", null)), /Next refresh possible at \d\d:\d\d/);
  assert.equal(h.arc.calls.length, before, "no fetch while rate limited");
  // The state action does not try either.
  h.clock.t += 60_000;
  await st(h);
  await h.mod.idle();
  assert.equal(h.arc.calls.length, before);
  await h.mod.stop?.();
});

test("hub: /rounds 404 → no raids and no error", async () => {
  const arc = fakeArc();
  arc.routes.set("/api/v2/user/rounds", () => errBody(404, "NOT_FOUND", "No rounds"));
  const h = setupHub({ arc });
  await h.start();
  const s = await st(h);
  assert.equal(s.setup, "ok");
  assert.deepEqual(s.raids, []);
  assert.equal(s.error, undefined);
  await h.mod.stop?.();
});

test("hub: ArcTracker unreachable at start → the saved state with an error", async () => {
  const first = setupHub();
  await first.start();
  const saved = fs.readFileSync(path.join(first.dir, "state.json"), "utf8");
  await first.mod.stop?.();
  const arc = fakeArc();
  const down = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  const h = setupHub({ arc: { ...arc, fetch: down }, files: { "state.json": saved } });
  h.clock.t += 60 * 60_000;
  await h.start();
  const s = await st(h);
  assert.equal(s.setup, "ok");
  assert.ok(s.error, "error set");
  assert.equal(s.quests[0]!.id, "q_a");
  assert.equal(s.profile!.name, "Raider");
  // Without a cache either: an error, no throw.
  const h2 = setupHub({ arc: { ...arc, fetch: down } });
  await h2.start();
  assert.ok((await st(h2)).error);
  await h.mod.stop?.();
  await h2.mod.stop?.();
});

test("hub: unknown item id in the stash is listed by its id, valued 0, no crash", async () => {
  const arc = fakeArc();
  arc.routes.set("/api/v2/user/stash", () => env({ items: [{ itemId: "who_knows", quantity: 4 }, { itemId: "gem", quantity: 1 }] }));
  const h = setupHub({ arc });
  await h.start();
  const s = await st(h);
  assert.deepEqual(s.stash!.items.map((v) => [v.id, v.name.en, v.value]), [["gem", "Gem", 5500], ["who_knows", "who_knows", 0]]);
  assert.equal(s.counters!.stash, 2);
  await h.mod.stop?.();
});

test("hub: no raid popup on keys error → ok, then one for a new raid", async () => {
  const arc = fakeArc();
  arc.routes.set("/api/v2/user/profile", () => errBody(401, "UNAUTHORIZED", "bad key"));
  const h = setupHub({ arc });
  await h.start();
  assert.equal((await st(h)).setup, "user-key-rejected");
  arc.routes.set("/api/v2/user/profile", () => env({ username: "Raider", level: 12 }));
  h.clock.t += 60_000;
  const ok = (await h.mod.handle("refresh", null)) as FlareState;
  assert.equal(ok.setup, "ok");
  assert.deepEqual(ok.popups, [], "first ok state: no popup");
  arc.routes.set("/api/v2/user/rounds", () => env({ rounds: [{ id: "r2", map: "blue-gate", endedAt: T0, outcome: "extracted" }, { id: "r1", map: "dam-battleground", endedAt: T0 - 3600_000, outcome: "extracted" }] }));
  h.clock.t += 60_000;
  const next = (await h.mod.handle("refresh", null)) as FlareState;
  assert.deepEqual(next.popups.map((p) => p.key), ["raid:r2"]);
  await h.mod.stop?.();
});

test("hub: match-ended retries at +15 s, +30 s, +1, +2, +3, +5 min until a new round, then a full refresh", async () => {
  const h = setupHub();
  await h.start();
  assert.equal(await h.mod.handle("match-ended", null), null);
  const retries = h.timers.filter((t) => !t.cleared && t.ms <= 5 * 60_000);
  assert.deepEqual(retries.map((t) => t.ms), [15_000, 30_000, 60_000, 120_000, 180_000, 300_000]);
  const before = userCalls(h.arc).length;
  h.clock.t += 15_000;
  retries[0]!.fn();
  await h.mod.idle();
  assert.equal(userCalls(h.arc).length, before + 1, "a retry only asks for the rounds");
  h.arc.routes.set("/api/v2/user/rounds", () => env({ rounds: [{ id: "r9", map: "blue-gate", endedAt: T0, outcome: "extracted" }] }));
  h.clock.t += 15_000;
  retries[1]!.fn();
  await h.mod.idle();
  const s = await st(h);
  assert.equal(s.raids[0]!.id, "r9");
  assert.ok(userCalls(h.arc).length >= before + 1 + 7, "full refresh after the new round");
  assert.ok(retries.slice(2).every((t) => t.cleared), "remaining retries cancelled");
  assert.ok(h.logs.some((l) => l.includes("new raid r9, full refresh")), "logged");
  await h.mod.stop?.();
});

test("hub: match-ended with no new round after the last check: logged once, back to the normal refresh", async () => {
  const h = setupHub();
  await h.start();
  await h.mod.handle("match-ended", null);
  assert.ok(h.logs.some((l) => l.includes("match ended: checking ArcTracker")));
  const retries = h.timers.filter((t) => !t.cleared && t.ms <= 5 * 60_000);
  for (const t of retries) {
    h.clock.t = T0 + t.ms;
    t.fn();
    await h.mod.idle();
  }
  assert.equal(h.logs.filter((l) => l.includes("no new raid on ArcTracker yet")).length, 1);
  await h.mod.stop?.();
});

test("hub: real user shapes → syncedAt, raids by roundEndedAt, a new round found after the match", async () => {
  const arc = fakeArc();
  for (const [name, data] of Object.entries(REAL_USER)) arc.routes.set(`/api/v2/user/${name}`, () => env(structuredClone(data)));
  const h = setupHub({ arc });
  await h.start();
  const s = await st(h);
  assert.equal(s.setup, "ok");
  assert.equal(s.syncedAt, Date.parse(SYNCED));
  assert.equal(s.completedQuests, 1);
  assert.deepEqual(s.raids.map((r) => r.id), ["rid-2", "rid-1"]);
  assert.equal(s.raidSummary!.profit, 5000);
  assert.deepEqual(s.raidSummary!.perMap, { "the-spaceport": 1, "pendola-pass": 1 });
  assert.equal(s.counters!.stash, 2, "the overflow is not a stash slot");
  assert.equal(s.counters!.stashValue, 5700, "ArcTracker's own stash value, as its overlay shows");
  assert.equal(s.counters!.stashMax, 10);
  // After a match: the rounds alone until a new one shows, by the round's `id`.
  await h.mod.handle("match-ended", null);
  const retries = h.timers.filter((t) => !t.cleared && t.ms <= 5 * 60_000);
  h.clock.t += 60_000;
  retries[0]!.fn();
  await h.mod.idle();
  assert.equal((await st(h)).raids[0]!.id, "rid-2", "same rounds: nothing new");
  // Same rounds, but ArcTracker synced again since: the freshness moves without a full refresh.
  const resynced = "2026-12-05T11:45:00.000Z";
  arc.routes.set("/api/v2/user/rounds", () => env({ ...structuredClone(REAL_USER.rounds), rounds: REAL_USER.rounds.rounds.map((r) => ({ ...r, syncedAt: resynced })) }));
  const users = userCalls(arc).length;
  const sent = h.events.length;
  h.clock.t += 60_000;
  retries[1]!.fn();
  await h.mod.idle();
  assert.equal(userCalls(arc).length, users + 1, "rounds only");
  assert.equal((await st(h)).syncedAt, Date.parse(resynced));
  assert.equal(h.events.length, sent + 1, "one broadcast for the new sync time");
  assert.equal(h.events.at(-1)!.payload.syncedAt, Date.parse(resynced));
  const newer = { ...REAL_USER.rounds.rounds[0]!, id: "rid-3", roundId: "round-3", roundEndedAt: "2026-12-05T11:30:00.000Z", map: "stella-montis", mapName: "Stella Montis" };
  const limit = (u: URL) => Number(u.searchParams.get("limit") ?? 50);
  arc.routes.set("/api/v2/user/rounds", (u) => env({ rounds: [newer, ...REAL_USER.rounds.rounds].slice(0, limit(u)), pagination: { total: 3, limit: limit(u), offset: 0 } }));
  h.clock.t += 60_000;
  retries[2]!.fn();
  await h.mod.idle();
  const next = await st(h);
  assert.equal(next.raids[0]!.id, "rid-3");
  assert.deepEqual(next.popups.map((p) => [p.key, p.map, p.text.en]), [["raid:rid-3", "stella-montis", "New raid on Stella Montis"]]);
  await h.mod.stop?.();
});

async function getImg(h: ReturnType<typeof setupHub>, sub: string) {
  let status = 0;
  let headers: Record<string, unknown> = {};
  let body: Buffer | undefined;
  const res = { writeHead: (s: number, hd: Record<string, unknown>) => { status = s; headers = hd; return res; }, end: (b?: Buffer) => { body = b; } } as unknown as ServerResponse;
  const handled = await h.mod.http!(sub, { method: "GET" } as IncomingMessage, res);
  return { handled, status, headers, body };
}

test("hub: /img/<id> serves the cached picture, only from cdn.arctracker.io", async () => {
  const h = setupHub();
  await h.start();
  const a = await getImg(h, "/img/fabric");
  assert.equal(a.handled, true);
  assert.equal(a.status, 200);
  assert.equal(a.headers["Content-Type"], "image/png");
  assert.equal(a.body!.length, 4);
  const n = h.arc.calls.filter((c) => c.path === "/items/v2/fabric.png").length;
  await getImg(h, "/img/fabric");
  assert.equal(h.arc.calls.filter((c) => c.path === "/items/v2/fabric.png").length, n, "fetched once, then from disk");
  assert.equal(h.arc.calls.find((c) => c.path === "/items/v2/fabric.png")!.redirect, "error", "the CDN can't redirect us elsewhere");
  assert.equal((await getImg(h, "/img/gem")).handled, false, "not on cdn.arctracker.io");
  assert.equal((await getImg(h, "/img/nope")).handled, false, "unknown item");
  assert.equal((await getImg(h, "/img/..%2Fkeys.json")).handled, false);
  assert.ok(!h.arc.calls.some((c) => c.path.includes("gem")));
  // Written through a temp file then renamed: only the picture is left in img\.
  assert.deepEqual(fs.readdirSync(path.join(h.dir, "img")), ["fabric.png"]);
  await h.mod.stop?.();
});

test("hub: an HTTP error reaches the Edge as our own translated line, not ArcTracker's text", async () => {
  const h = setupHub();
  await h.start();
  h.arc.routes.set("/api/v2/user/profile", () => errBody(500, "INTERNAL", "stack trace here"));
  h.clock.t += 3 * 60_000;
  const s = (await h.mod.handle("refresh", null)) as FlareState;
  assert.equal(s.error, "ArcTracker answered 500");
  await h.mod.stop?.();
});
// Fix round 1: our hourly budget and no tick loop while blocked.
const live = (h: ReturnType<typeof setupHub>) => h.timers.filter((t) => !t.cleared);

test("hub: at most 50 user requests per rolling hour, then Refresh says when", async () => {
  const h = setupHub();
  await h.start();
  let refused = 0;
  for (let i = 0; i < 12; i++) {
    h.clock.t += 60_000;
    try {
      await h.mod.handle("refresh", null);
    } catch (e) {
      assert.match(String(e), /Next refresh possible at \d\d:\d\d/);
      refused++;
    }
  }
  assert.ok(userCalls(h.arc).length <= 50, `user requests: ${userCalls(h.arc).length}`);
  assert.ok(refused > 0);
  await h.mod.stop?.();
});

async function noTickLoop(h: ReturnType<typeof setupHub>, blockedFor: number) {
  const calls = h.arc.calls.length;
  const events = h.events.length;
  for (let i = 0; i < 5; i++) {
    const timer = live(h).at(-1)!;
    assert.ok(timer.ms >= Math.min(blockedFor, 60_000), `next tick in ${timer.ms} ms`);
    h.clock.t += 1000; // even if a timer fires early
    timer.fn();
    await h.mod.idle();
  }
  assert.equal(h.arc.calls.length, calls, "no request while blocked");
  assert.equal(h.events.length, events, "no broadcast while nothing changes");
}

test("hub: blocked by our budget → one timer to the end of the block, no loop, no broadcasts", async () => {
  const h = setupHub();
  await h.start();
  for (let i = 0; i < 10; i++) {
    h.clock.t += 30_000;
    try { await h.mod.handle("refresh", null); } catch { /* blocked */ }
  }
  // The last real try is now longer ago than what's left of the block (the case that used to loop every second).
  h.clock.t += 30 * 60_000;
  await noTickLoop(h, 10 * 60_000);
  // The block ends: the tick refreshes once.
  h.clock.t += 61 * 60_000;
  live(h).at(-1)!.fn();
  await h.mod.idle();
  assert.ok(h.arc.calls.length > 0);
  assert.ok(live(h).at(-1)!.ms >= 9 * 60_000, "then back to the 10-minute rhythm");
  await h.mod.stop?.();
});

test("hub: a long 429 → no tick loop, no broadcasts until X-RateLimit-Reset", async () => {
  const h = setupHub();
  await h.start();
  h.arc.routes.set("/api/v2/user/profile", () => errBody(429, "RATE_LIMITED", "Rate limit exceeded", { "X-RateLimit-Reset": String(Math.floor((h.clock.t + 40 * 60_000) / 1000)) }));
  h.clock.t += 3 * 60_000;
  await h.mod.handle("refresh", null);
  h.clock.t += 25 * 60_000;
  await noTickLoop(h, 10 * 60_000);
  await h.mod.stop?.();
});
// ---- the island's pop-up queue ----

function fakePopupTimers() {
  const clock = { t: 0 };
  const live: { fn: () => void; at: number; cleared: boolean }[] = [];
  const timers = {
    now: () => clock.t,
    set: (fn: () => void, ms: number) => { const h = { fn, at: clock.t + ms, cleared: false }; live.push(h); return h; },
    clear: (h: unknown) => { (h as { cleared: boolean }).cleared = true; },
  };
  /** Moves the clock, firing what falls due on the way. */
  const advance = (ms: number) => {
    const end = clock.t + ms;
    for (;;) {
      const next = live.filter((h) => !h.cleared && h.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      clock.t = next.at;
      next.cleared = true;
      next.fn();
    }
    clock.t = end;
  };
  const running = () => live.filter((h) => !h.cleared).length;
  return { timers, advance, running };
}

const pop = (key: string): FlarePopup => ({ key, kind: "quest-step", text: { en: key } });

test("popup queue: no island on screen → the pop-up waits, its 6 s run only while one shows it", () => {
  const { timers, advance, running } = fakePopupTimers();
  let changes = 0;
  const q = createPopupQueue({ ms: 6000, max: 4, maxAgeMs: 120_000, timers, onChange: () => changes++ });
  q.add([pop("a")]);
  assert.equal(q.current()?.key, "a");
  assert.equal(running(), 0, "no island: no timer");
  advance(60_000);
  assert.equal(q.current()?.key, "a", "still waiting for an island");
  const unwatch = q.watch();
  advance(4000);
  assert.equal(q.current()?.key, "a");
  unwatch(); // the island goes (RaiderFlare's raid pill wins, say) with 2 s left
  assert.equal(running(), 0);
  advance(60_000);
  assert.equal(q.current()?.key, "a");
  q.watch();
  advance(1999);
  assert.equal(q.current()?.key, "a");
  advance(1);
  assert.equal(q.current(), undefined, "shown 6 s in all");
  assert.ok(changes >= 2);
});

test("popup queue: newest first, at most 4 waiting, the next follows; drop closes at once; two islands count once each", () => {
  const { timers, advance } = fakePopupTimers();
  const q = createPopupQueue({ ms: 6000, max: 4, maxAgeMs: 120_000, timers, onChange: () => {} });
  const a = q.watch();
  const b = q.watch();
  q.add(["1", "2", "3", "4", "5", "6"].map(pop));
  assert.equal(q.current()?.key, "6");
  advance(6000);
  assert.equal(q.current()?.key, "5");
  q.drop();
  assert.equal(q.current()?.key, "4");
  a();
  a(); // twice: counted once
  advance(6000);
  assert.equal(q.current()?.key, "3", "island b still shows it");
  b();
  advance(60_000);
  assert.equal(q.current()?.key, "3", "no island left: it waits");
});

test("popup queue: pop-ups no island showed within 2 minutes are dropped unseen; one already on screen is not", () => {
  const { timers, advance } = fakePopupTimers();
  const q = createPopupQueue({ ms: 6000, max: 4, maxAgeMs: 120_000, timers, onChange: () => {} });
  q.add([pop("old1"), pop("old2")]);
  advance(60 * 60_000); // an hour on the FlareSync tab: no island
  assert.equal(q.current(), undefined, "old news is not offered");
  q.add([pop("fresh")]);
  assert.equal(q.current()?.key, "fresh", "the stale ones are cleared out, the new one is in front");
  const unwatch = q.watch();
  advance(2000);
  unwatch(); // seen, then hidden for long
  advance(60 * 60_000);
  const u1 = q.watch();
  assert.equal(q.current()?.key, "fresh", "a pop-up already shown keeps its remaining time");
  advance(4000);
  assert.equal(q.current(), undefined);
  u1();
  // Waiting unseen for less than the limit: still shown.
  q.add([pop("soon")]);
  advance(90_000);
  q.watch();
  assert.equal(q.current()?.key, "soon");
});

// ---- ARC Tracker's PC app database (synthetic, same tables as its arctracker-local.sqlite) ----

type Sql = { DatabaseSync: new (f: string) => { exec(s: string): void; prepare(s: string): { run(...a: unknown[]): unknown }; close(): void } };
const sqlite = (process as unknown as { getBuiltinModule(id: string): unknown }).getBuiltinModule("node:sqlite") as Sql;

function makeLocalDb(o: { level?: number; quests?: Record<string, { state: string; done?: number; total?: number }>; research?: Record<string, number>; tracked?: object[]; raids?: object; file?: string } = {}) {
  const file = o.file ?? path.join(fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-atl-")), "arctracker-local.sqlite");
  fs.rmSync(file, { force: true });
  const db = new sqlite.DatabaseSync(file);
  db.exec(`create table account_records (kind text, key text, source text, rev integer, record text);
    create table player (id integer primary key, level integer);
    create table tracking_items (target text, json text, removed_at integer);
    create table companion_cache (key text primary key, json text);`);
  const rec = db.prepare("insert into account_records values (?, ?, 'game', 1, ?)");
  if (o.level !== undefined) rec.run("player", "me", JSON.stringify({ value: { level: o.level, xpCurrent: 10 } }));
  for (const [k, v] of Object.entries(o.quests ?? {})) rec.run("quest", k, JSON.stringify({ value: v }));
  for (const [k, v] of Object.entries(o.research ?? {})) rec.run("research", k, JSON.stringify({ value: v }));
  const tr = db.prepare("insert into tracking_items values (?, ?, ?)");
  for (const t of o.tracked ?? []) tr.run("x", JSON.stringify(t), (t as { removedAt?: number }).removedAt ?? null);
  if (o.raids) db.prepare("insert into companion_cache values ('raids_stats', ?)").run(JSON.stringify(o.raids));
  db.prepare("insert into companion_cache values ('auth', ?)").run(JSON.stringify({ token: "never-read" }));
  db.close();
  return file;
}

const RAIDS_STATS = { totals: { raids: 120, profit: 60000, profitRaids: 100, valueOut: 240000, valueRaids: 120, xp: 9000 }, maps: [{ mapId: "dam-battleground", raids: 70 }, { mapId: "the-spaceport", raids: 50 }] };

test("readLocal: level, quests, research, tracked items (removed and paused left out), raid totals", () => {
  const file = makeLocalDb({
    level: 42,
    quests: { q1: { state: "in_progress", done: 1, total: 2 }, q2: { state: "completed" } },
    research: { perk_a: 2, perk_b: 0 },
    tracked: [
      { target: { kind: "item", id: "gem" }, amount: 3 },
      { target: { kind: "item", id: "plate" } },
      { target: { kind: "item", id: "scrap" }, removedAt: 5 },
      { target: { kind: "item", id: "bolt" }, pausedAt: 5 },
      { target: { kind: "quest", id: "q1" } },
    ],
    raids: RAIDS_STATS,
  });
  const l = readLocal(file)!;
  assert.equal(l.level, 42);
  assert.deepEqual(l.tracked, [{ itemId: "gem", amount: 3 }, { itemId: "plate" }]);
  assert.deepEqual(l.quests.get("q1"), { state: "in_progress", done: 1, total: 2 });
  assert.deepEqual([...l.research], [["perk_a", 2], ["perk_b", 0]]);
  assert.deepEqual(l.raids, { count: 120, profit: 60000, profitRaids: 100, value: 240000, valueRaids: 120, xp: 9000, perMap: { "dam-battleground": 70, "the-spaceport": 50 } });
  assert.ok(l.at > 0);
});

test("readLocal: no file, or a file that is not ARC Tracker's, leaves FlareSync on the API alone", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-atl-"));
  assert.equal(readLocal(path.join(dir, "none.sqlite")), undefined);
  assert.equal(readLocal(undefined), undefined);
  const junk = path.join(dir, "junk.sqlite");
  fs.writeFileSync(junk, "not a database");
  const warns: string[] = [];
  assert.equal(readLocal(junk, (m) => warns.push(m)), undefined);
  assert.ok(warns.length > 0);
  const empty = new sqlite.DatabaseSync(path.join(dir, "empty.sqlite"));
  empty.exec("create table other (x)");
  empty.close();
  assert.equal(readLocal(path.join(dir, "empty.sqlite"), () => {}), undefined);
});

test("withLocal: quest states, the quests in progress only, tracked items counted to find", () => {
  const local = readLocal(makeLocalDb({ quests: { q1: { state: "completed" }, q2: { state: "in_progress", done: 0 } }, tracked: [{ target: { kind: "item", id: "gem" }, amount: 2 }, { target: { kind: "item", id: "fabric" } }] }))!;
  const u = withLocal(user(), local);
  assert.ok(u.questsDone.has("q1"));
  assert.ok(!u.questsDone.has("q2")); // the API said done, the game says in progress
  assert.deepEqual([...u.questsOpen!], ["q2"]);
  const { needed } = neededItems(pub(), u);
  assert.ok(!needed.some((n) => n.reasons.some((r) => r.label.en === "Cloth"))); // q1 done
  const gem = needed.find((n) => n.id === "gem")!;
  assert.deepEqual(gem.reasons.map((r) => [r.kind, r.qty, r.label.fr]), [["tracked", 2, "dans ARC Tracker"]]);
  assert.equal(gem.need, 2);
  assert.equal(withLocal(user(), undefined).questsOpen, undefined);
});

test("withLocal: research states from the app, not from what the stash holds", () => {
  const p = pub();
  p.items.set("perk", { ...item("perk", 0), type: "Research", research: { level: 1, points: 1, cost: [{ itemId: "gem", qty: 1 }] } });
  const plain = researchRows(p, user({ stash: [{ itemId: "perk", qty: 1 }] }));
  assert.equal(plain.find((r) => r.id === "perk")!.state, "done");
  const local = readLocal(makeLocalDb({ research: { perk: 0 } }))!;
  const rows = researchRows(p, withLocal(user({ stash: [{ itemId: "perk", qty: 1 }] }), local));
  assert.notEqual(rows.find((r) => r.id === "perk")!.state, "done");
});

test("withLocalRaids: the app's totals, the API's chart", () => {
  const s = raidSummary([], 3);
  const l = readLocal(makeLocalDb({ raids: RAIDS_STATS }))!.raids;
  const out = withLocalRaids(s, l);
  assert.equal(out.count, 120);
  assert.equal(out.avgProfit, 600);
  assert.equal(out.avgValue, 2000);
  assert.deepEqual(out.perMap, { "dam-battleground": 70, "the-spaceport": 50 });
  assert.equal(out.series, s.series);
  assert.equal(withLocalRaids(s, undefined), s);
});

test("hub: ARC Tracker's PC app data on top of the API, rebuilt when the file changes (no API call)", async () => {
  const file = makeLocalDb({ level: 61, quests: { q_a: { state: "completed" }, q_b: { state: "in_progress", done: 0 } }, raids: RAIDS_STATS, tracked: [{ target: { kind: "item", id: "shard" }, amount: 4 }] });
  const h = setupHub({ localDb: file });
  await h.start();
  let s = await st(h);
  assert.equal(s.profile!.level, 61);
  assert.deepEqual(s.quests.map((q) => q.id), ["q_b"]);
  assert.equal(s.raidSummary!.count, 120);
  assert.ok(s.needed.some((n) => n.id === "shard" && n.reasons.some((r) => r.kind === "tracked")));
  assert.ok(s.localAt);
  const calls = h.arc.calls.length;
  makeLocalDb({ file, level: 62, quests: { q_a: { state: "completed" }, q_b: { state: "completed" } } });
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
  const tick = h.timers.filter((t) => !t.cleared && t.ms === 30_000).at(-1)!;
  tick.fn();
  s = await st(h);
  assert.equal(s.profile!.level, 62);
  assert.deepEqual(s.quests, []);
  assert.equal(h.arc.calls.length, calls);
  assert.equal(h.events.at(-1)!.payload.profile!.level, 62);
  h.mod.stop?.();
});