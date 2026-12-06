import assert from "node:assert/strict";
import { test } from "node:test";
import { arcByCode, arcsDropping, arcsOn, ARCS, TOTAL_ARC } from "../../../modules/arc-raiders/arcs.ts";

test("arcs: the 24 ARC, each with a French name, known maps, a rank, and its own drops", () => {
  const maps = new Set(["dam-battleground", "the-spaceport", "blue-gate", "buried-city", "stella-montis", "riven-tides", "pendola-pass"]);
  assert.equal(ARCS.length, TOTAL_ARC);
  assert.equal(new Set(ARCS.map((a) => a.id)).size, TOTAL_ARC);
  for (const a of ARCS) {
    assert.ok(a.name.fr && a.weakness?.fr, a.id);
    assert.ok(a.rank >= 1 && a.rank <= TOTAL_ARC, a.id);
    for (const s of a.spawns) assert.ok(maps.has(s.map), `${a.id}: ${s.map}`);
    assert.equal(new Set(a.spawns.map((s) => s.map)).size, a.spawns.length, a.id);
    // Bosses come only with a condition.
    if (a.move === "boss") assert.ok(a.spawns.every((s) => s.only?.length), a.id);
    assert.ok(a.drops.length > 0, a.id);
  }
});

test("arcsOn: a map's own ARC, toughest first; bosses and Frigate Hydras only with their condition on", () => {
  const dam = arcsOn("dam-battleground");
  assert.ok(!dam.some((h) => h.arc.move === "boss"));
  assert.ok(!dam.some((h) => h.arc.id === "hydra"));
  assert.equal(dam[0]!.arc.id, "arc-turbine");
  assert.equal(dam.at(-1)!.arc.id, "tick");
  const night = arcsOn("dam-battleground", ["Harvester", "Night Raid"]);
  assert.equal(night[0]!.arc.id, "queen"); // Matriarch at Dam needs Matriarch
  assert.ok(!night.some((h) => h.arc.id === "matriarch"));
  assert.deepEqual(night.find((h) => h.arc.id === "tick")!.boost, ["Night Raid"]);
  assert.ok(arcsOn("blue-gate", ["ARC Frigate"]).some((h) => h.arc.id === "hydra"));
  // Pendola Pass's own: Bully, Skulker, Hydra without a condition.
  const pendola = arcsOn("pendola-pass").map((h) => h.arc.id);
  for (const id of ["bully", "skulker", "hydra"]) assert.ok(pendola.includes(id), id);
  assert.ok(arcsOn("riven-tides").length > 10);
  assert.ok(!arcsOn("stella-montis").some((h) => h.arc.id === "spotter")); // no fixed spawn
});

test("arcByCode / arcsDropping: ArcTracker's code names, the easiest ARC first", () => {
  assert.equal(arcByCode("Chonk")!.name.en, "Bastion");
  assert.equal(arcByCode("Peppermint")!.name.fr, "Reine");
  assert.equal(arcByCode("Meerkat")!.name.fr, "Rôdeur");
  assert.equal(arcByCode("Monolith")!.id, "arc-turbine");
  assert.equal(arcByCode("Gecko"), undefined);
  assert.deepEqual(arcsDropping("arc_alloy").slice(0, 3).map((a) => a.id), ["tick", "fireball", "pop"]);
  assert.deepEqual(arcsDropping("queen_reactor").map((a) => a.id), ["queen"]);
});
