import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ISLAND_SETTINGS } from "@raidtech/protocol";
import { islandsFor } from "../../widget/src/islands/rank.ts";
import type { IslandEntry } from "../../widget/src/islands/store.ts";

const entry = (source: string, module: string, notify = false): IslandEntry => ({
  source,
  name: source,
  module,
  order: 0,
  spec: { key: source, priority: notify ? "info" : "live", notify },
  open() {},
});
const on = { ...DEFAULT_ISLAND_SETTINGS, enabled: true };

test("islands for a screen: the active Edge's own island is left out, its add-ons' notifications stay", () => {
  const raid = entry("arc-raiders", "arc-raiders");
  const pop = entry("flaresync", "arc-raiders", true);
  assert.deepEqual(
    islandsFor([raid, pop], on, "arc-raiders").map((i) => i.e.source),
    ["flaresync"],
  );
  // Elsewhere, the pop-up takes RaiderFlare's place while it lasts.
  assert.deepEqual(
    islandsFor([raid, pop], on, "home").map((i) => i.e.source),
    ["flaresync"],
  );
});

test("islands for a screen: an add-on island that is not a notification stays hidden in its parent", () => {
  const live = entry("flaresync", "arc-raiders");
  assert.deepEqual(islandsFor([live], on, "arc-raiders"), []);
});
