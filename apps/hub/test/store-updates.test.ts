import assert from "node:assert/strict";
import { test } from "node:test";
import type { CatalogItem } from "@raidtech/protocol";
import { notesBetween, storeUpdates, updatableNow, versionNewer } from "../../widget/src/storeUpdates.ts";

test("Store notes: an update shows every version it brings, a card only its own", () => {
  const log = ["1.10.0", "1.9.1", "1.9.0", "1.8.0"].map((version) => ({ version, notes: [version] }));
  assert.deepEqual(notesBetween(log, "1.10.0", "1.9.0").map((e) => e.version), ["1.10.0", "1.9.1"]);
  assert.deepEqual(notesBetween(log, "1.9.1", "1.8.0").map((e) => e.version), ["1.9.1", "1.9.0"]);
  assert.deepEqual(notesBetween(log, "1.10.0").map((e) => e.version), ["1.10.0"]);
  assert.deepEqual(notesBetween(undefined, "1.0.0", "0.9.0"), []);
  assert.ok(versionNewer("1.10.0", "1.9.9"));
  assert.ok(!versionNewer("1.9.0", "1.9.0"));
});

const item = (id: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id,
  name: id,
  version: "1.0.0",
  verified: true,
  size: 1,
  installed: "1.0.0",
  update: false,
  compatible: true,
  ...extra,
});

test("Store updates: an add-on update is listed right after its parent", () => {
  const items = [
    item("addon", { addonOf: "parent", update: true }),
    item("other", { update: true }),
    item("parent", { update: true }),
    item("quiet"),
  ];
  assert.deepEqual(storeUpdates(items).map((m) => m.id), ["other", "parent", "addon"]);
});

test("Store updates: an add-on update shows even when its parent is up to date (the red dot agrees)", () => {
  const items = [item("parent"), item("addon", { addonOf: "parent", update: true })];
  assert.deepEqual(storeUpdates(items).map((m) => m.id), ["addon"]);
  assert.equal(storeUpdates([item("parent"), item("addon", { addonOf: "parent" })]).length, 0);
});

test("Store updates: an add-on whose parent is not in the catalogue is listed on its own", () => {
  assert.deepEqual(storeUpdates([item("addon", { addonOf: "gone", update: true })]).map((m) => m.id), ["addon"]);
});

test("Store updates: Update all starts only what can install now and is not already running", () => {
  const updates = storeUpdates([
    item("parent", { update: true }),
    item("addon", { addonOf: "parent", update: true, compatible: false, reason: "Update parent to 2.0.0" }),
    item("busy", { update: true }),
  ]);
  assert.deepEqual(updatableNow(updates, (id) => id === "busy").map((m) => m.id), ["parent"]);
});
