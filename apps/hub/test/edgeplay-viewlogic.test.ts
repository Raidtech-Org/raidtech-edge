import assert from "node:assert/strict";
import { test } from "node:test";
import { calmClass, fitRack, leadFirst, memoryFor, pickSelected } from "../../../modules/edgeplay/viewlogic.ts";
import type { GameView } from "../../../modules/edgeplay/types.ts";

const g = (id: string, lastPlayed?: number) => ({ id, name: id, lastPlayed }) as unknown as GameView;
const ids = (l: GameView[]) => l.map((x) => x.id);

test("leadFirst puts the running game first", () => {
  const list = [g("a", 10), g("b", 5), g("c", 99)];
  assert.deepEqual(ids(leadFirst(list, "b", false)), ["b", "a", "c"]);
  assert.deepEqual(ids(list), ["a", "b", "c"]);
});

test("leadFirst picks the most recent whatever the sort", () => {
  const list = [g("a", 10), g("b"), g("c", 99), g("d", 99)];
  assert.deepEqual(ids(leadFirst(list, undefined, false)), ["c", "a", "b", "d"]);
});

test("leadFirst leaves the hidden tab and an unplayed library alone", () => {
  const list = [g("a", 10), g("b", 20)];
  assert.deepEqual(ids(leadFirst(list, "b", true)), ["a", "b"]);
  assert.notEqual(leadFirst(list, "b", true), list);
  const none = [g("a"), g("b")];
  assert.deepEqual(ids(leadFirst(none, undefined, false)), ["a", "b"]);
  assert.notEqual(leadFirst(none, undefined, false), none);
  assert.deepEqual(ids(leadFirst(none, "zzz", false)), ["a", "b"]);
  assert.deepEqual(leadFirst([], undefined, false), []);
});

test("memoryFor resets on a new key and keeps on the same key", () => {
  const m = memoryFor("grid|name|all");
  m.selected = "a";
  assert.equal(memoryFor("grid|name|all"), m);
  const n = memoryFor("shelf|name|all");
  assert.notEqual(n, m);
  assert.deepEqual(n, {});
  assert.equal(memoryFor("shelf|name|all"), n);
  assert.deepEqual(memoryFor("grid|name|all"), {});
});

test("memory falls back when the game is gone", () => {
  const list = [g("a"), g("b")];
  assert.equal(pickSelected(list, { selected: "b" })?.id, "b");
  assert.equal(pickSelected(list, { selected: "gone" })?.id, "a");
  assert.equal(pickSelected(list, {})?.id, "a");
  assert.equal(pickSelected([], { selected: "a" }), undefined);
});

test("calmClass truth table", () => {
  assert.equal(calmClass(false, true), "");
  assert.equal(calmClass(false, undefined), "");
  assert.equal(calmClass(true, true), " ep-calm");
  assert.equal(calmClass(true, undefined), " ep-calm");
  assert.equal(calmClass(false, false), " ep-calm");
  assert.equal(calmClass(true, false), " ep-calm");
});

test("fitRack grows a few cartridges and keeps the smallest size for many", () => {
  // A 1505 x 568 rack (the Xeneon Edge lying), 12 px between cartridges, 2 rows at most.
  const fit = (n: number) => fitRack(n, 1505, 568, 12, 2);
  assert.deepEqual(fit(1), { rows: 1, h: 568 });
  assert.deepEqual(fit(4), { rows: 1, h: 568 });
  // 6 in one row would be narrower than the height allows: they shrink to fit the width.
  assert.equal(fit(6).rows, 1);
  assert.ok(fit(6).h < 568 && fit(6).h > 278);
  // Many: 2 rows filling the height, the rack scrolls.
  assert.deepEqual(fit(40), { rows: 2, h: 278 });
  // Never smaller than 2 full rows, never bigger than the height.
  for (let n = 1; n <= 60; n++) {
    const f = fit(n);
    assert.ok(f.h >= 278 && f.h <= 568, `n=${n}`);
  }
  // A short widget: one row only.
  assert.deepEqual(fitRack(30, 1505, 300, 12, 1), { rows: 1, h: 300 });
});
