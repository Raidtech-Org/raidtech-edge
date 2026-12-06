import assert from "node:assert/strict";
import { test } from "node:test";
import { fitIslands, type FitItem } from "../../widget/src/islands/fit.ts";

const dots = (n: number) => (n ? 52 + 44 * (n - 1) : 0);
const call: FitItem = { id: "discord", rank: 4, full: 236, slim: 118 };
const game: FitItem = { id: "edgeplay", rank: 1, full: 196, slim: 92 };
const raid: FitItem = { id: "arc-raiders", rank: 1, full: 204, slim: 92 };
// Ranks as islandRank gives them: a notification (5) over EdgeCord's call (4) over the rest (1).
const pop: FitItem = { id: "flaresync", rank: 5, full: 214, slim: 52 };

test("islands fit: all whole when there is room, from the widest to the narrowest", () => {
  const r = fitIslands([game, call, raid], 1000, dots);
  assert.deepEqual(r.shown, [
    { id: "discord", state: "full" },
    { id: "arc-raiders", state: "full" },
    { id: "edgeplay", state: "full" },
  ]);
  assert.deepEqual(r.dots, []);
});

test("islands fit: the least important goes compact first, the narrowest among equals", () => {
  // 236 + 196 + 204 = 636: one compaction is enough; game (196) is narrower than raid (204), both rank 1.
  const r = fitIslands([call, game, raid], 560, dots);
  assert.deepEqual(r.shown, [
    { id: "discord", state: "full" },
    { id: "arc-raiders", state: "full" },
    { id: "edgeplay", state: "slim" },
  ]);
});

test("islands fit: a notification stays whole the longest, then EdgeCord", () => {
  const r = fitIslands([call, game, raid, pop], 600, dots);
  // 236 + 214 + 92 + 92 = 634 > 600: then EdgeCord's call goes compact before the notification.
  assert.deepEqual(r.shown, [
    { id: "flaresync", state: "full" },
    { id: "discord", state: "slim" },
    { id: "edgeplay", state: "slim" },
    { id: "arc-raiders", state: "slim" },
  ]);
  assert.equal(fitIslands([call, game, raid, pop], 700, dots).shown.find((s) => s.id === "discord")?.state, "full");
});

test("islands fit: all compact and still too wide, the least important waits in +N", () => {
  const r = fitIslands([call, game, raid, pop], 300, dots);
  assert.ok(r.dots.length > 0);
  assert.ok(!r.dots.includes("discord"));
  const shown = r.shown.reduce((a, s) => a + (s.state === "slim" ? [call, game, raid, pop].find((i) => i.id === s.id)!.slim : 0), 0);
  assert.ok(shown + dots(r.dots.length) <= 300);
});

test("islands fit: one island too wide alone stays shown", () => {
  const r = fitIslands([call], 50, dots);
  assert.deepEqual(r.shown, [{ id: "discord", state: "slim" }]);
  assert.deepEqual(r.dots, []);
});

test("islands fit: a compact island grows back only with room to spare", () => {
  const last = fitIslands([call, game, raid], 560, dots);
  // 636 wide whole: at 640 it would fit, but by less than HOLD; it stays compact.
  assert.equal(fitIslands([call, game, raid], 640, dots, last).shown.find((s) => s.id === "edgeplay")?.state, "slim");
  assert.equal(fitIslands([call, game, raid], 660, dots, last).shown.find((s) => s.id === "edgeplay")?.state, "full");
});

test("islands fit: two islands swap places only for a clear difference in width", () => {
  const last = fitIslands([call, game, raid], 1000, dots);
  assert.deepEqual(last.shown.map((s) => s.id), ["discord", "arc-raiders", "edgeplay"]);
  // The game grows by 12 px, now 4 px wider than the raid: it keeps its place.
  const grown = { ...game, full: 208 };
  assert.deepEqual(fitIslands([call, grown, raid], 1000, dots, last).shown.map((s) => s.id), ["discord", "arc-raiders", "edgeplay"]);
  // Clearly wider than both: it moves to the left end.
  const wide = { ...game, full: 290 };
  assert.deepEqual(fitIslands([call, wide, raid], 1000, dots, last).shown.map((s) => s.id), ["edgeplay", "discord", "arc-raiders"]);
});
