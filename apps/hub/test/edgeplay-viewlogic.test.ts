import assert from "node:assert/strict";
import { test } from "node:test";
import { calmClass, leadFirst, memoryFor, pickSelected } from "../../../modules/edgeplay/viewlogic.ts";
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
