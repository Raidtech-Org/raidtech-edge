import assert from "node:assert/strict";
import { test } from "node:test";
import { readDock } from "../src/app.ts";

test("readDock keeps clean ids and the pinned Edges", () => {
  assert.deepEqual(readDock({ order: ["home", "home", "Bad Id", 3], hidden: ["media"], pinned: ["discord", "obs", "discord"] }), {
    order: ["home"],
    hidden: ["media"],
    pinned: ["discord", "obs"],
  });
});

test("readDock leaves pinned out of layouts saved before the Edges app", () => {
  assert.deepEqual(readDock({ order: ["home"], hidden: [] }), { order: ["home"], hidden: [] });
  assert.deepEqual(readDock(null), { order: [], hidden: [] });
  assert.deepEqual(readDock({ order: [], hidden: [], pinned: [] }), { order: [], hidden: [], pinned: [] });
});
