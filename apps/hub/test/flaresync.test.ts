import assert from "node:assert/strict";
import { test } from "node:test";
import { neededItems, popupsBetween, verdicts } from "../../../modules/flaresync/compute.ts";
import type { FlareState, PublicData, PubItem, UserData } from "../../../modules/flaresync/types.ts";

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

test("verdicts: sell when value beats materials", () => {
  const p = pub();
  const u = user({ stash: [{ itemId: "gem", qty: 2 }], loadout: [] });
  const v = verdicts(p, u, neededItems(p, u).needed).find((x) => x.id === "gem")!;
  assert.equal(v.kind, "sell");
  assert.equal(v.materials, 2750);
  assert.equal(v.sell, 5500);
  assert.equal(v.stackValue, 11000);
});

test("verdicts: recycle when materials beat value", () => {
  const p = pub();
  const u = user({ stash: [{ itemId: "scrap", qty: 1 }], loadout: [] });
  const v = verdicts(p, u, neededItems(p, u).needed).find((x) => x.id === "scrap")!;
  assert.equal(v.kind, "recycle");
  assert.equal(v.materials, 400);
});

test("verdicts: still-needed item is keep, sorted by stack value, unknown ids absent", () => {
  const p = pub();
  const u = user({ stash: [{ itemId: "fabric", qty: 12 }, { itemId: "gem", qty: 1 }, { itemId: "nope", qty: 9 }], loadout: [] });
  const out = verdicts(p, u, neededItems(p, u).needed);
  assert.equal(out.find((x) => x.id === "fabric")!.kind, "keep");
  assert.ok(!out.some((x) => x.id === "nope"));
  assert.deepEqual(out.map((x) => x.id), ["gem", "fabric"]);
});

function state(over: Partial<FlareState> = {}): FlareState {
  return {
    setup: "ok", needed: [], owned: [], verdicts: [], completedQuests: 0, raids: [], popups: [],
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
  assert.deepEqual(popupsBetween(state({ raids: [raid] }), state({ raids: [raid] })), []);
});
