import assert from "node:assert/strict";
import { test } from "node:test";
import { arcByCode, arcsDropping, arcsOn, ARCS } from "../../../modules/arc-raiders/arcs.ts";

test("arcs: every ARC has a French name, kind and weak point, known maps, and its own drops", () => {
  const maps = new Set(["dam-battleground", "the-spaceport", "blue-gate", "buried-city", "stella-montis"]);
  for (const a of ARCS) {
    assert.ok(a.name.fr && a.kind.fr && a.weakness.fr, a.id);
    for (const m of a.maps) assert.ok(maps.has(m), `${a.id}: ${m}`);
    assert.ok(a.boss ? a.maps.length === 0 && !!a.condition : a.maps.length > 0, a.id);
    assert.ok(a.drops.length > 0, a.id);
  }
});

test("arcsOn: a map's own ARC, most dangerous first; bosses only with their condition on", () => {
  const dam = arcsOn("dam-battleground");
  assert.ok(!dam.some((a) => a.boss));
  assert.equal(dam[0]!.threat, "critical");
  assert.equal(dam.at(-1)!.threat, "low");
  const withQueen = arcsOn("dam-battleground", ["Harvester", "Night Raid"]);
  assert.equal(withQueen[0]!.id, "arc_the_queen");
  assert.deepEqual(arcsOn("stella-montis").map((a) => a.id).includes("arc_shredder"), true);
  assert.deepEqual(arcsOn("riven-tides"), []); // newer than the data
});

test("arcByCode / arcsDropping: ArcTracker's code names, the easiest ARC first", () => {
  assert.equal(arcByCode("Chonk")!.name.en, "Bastion");
  assert.equal(arcByCode("Peppermint")!.name.fr, "Reine");
  assert.equal(arcByCode("Meerkat"), undefined);
  assert.equal(arcsDropping("arc_alloy")[0]!.id, "arc_surveyor");
  assert.deepEqual(arcsDropping("queen_reactor").map((a) => a.id), ["arc_the_queen"]);
});
