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

test("readDock keeps at most 3 clean dock slots", () => {
  assert.deepEqual(readDock({ order: [], hidden: [], slots: ["media", "media", "Bad", "discord", "system", "store"] }), {
    order: [],
    hidden: [],
    slots: ["media", "discord", "system"],
  });
});

test("readDock keeps the Edges app's order and favorites, clean", () => {
  assert.deepEqual(readDock({ order: [], hidden: [], edges: ["obs", "discord", "obs", "Bad Id"], favorites: ["discord", 4] }), {
    order: [],
    hidden: [],
    edges: ["obs", "discord"],
    favorites: ["discord"],
  });
});

test("readDock leaves pinned out of layouts saved before the Edges app", () => {
  assert.deepEqual(readDock({ order: ["home"], hidden: [] }), { order: ["home"], hidden: [] });
  assert.deepEqual(readDock(null), { order: [], hidden: [] });
  assert.deepEqual(readDock({ order: [], hidden: [], pinned: [] }), { order: [], hidden: [], pinned: [] });
});
