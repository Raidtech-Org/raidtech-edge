import assert from "node:assert/strict";
import { test } from "node:test";
import { gridLayout, MAX_ASPECT, MIN_ASPECT, MIN_TOUCH } from "../../../modules/edgeplay/views/gridlayout.ts";

const GAP = 16;
const used = (l: { cols: number; rows: number; cellW: number; cellH: number }) => ({
  w: l.cols * l.cellW + (l.cols - 1) * GAP,
  h: l.rows * l.cellH + (l.rows - 1) * GAP,
});

test("lying: a small or medium library fits on screen", () => {
  for (const n of [1, 2, 3, 12, 16, 24, 40]) {
    const l = gridLayout(n, 2400, 560, GAP);
    assert.equal(l.kind, "fit", String(n));
    if (l.kind === "fit") {
      assert.ok(l.cols * l.rows >= n, String(n));
      assert.ok(l.cellH >= MIN_TOUCH);
    }
  }
});

test("lying, 16 games (the Xeneon library): three rows that fill the whole area", () => {
  const l = gridLayout(16, 2400, 560, GAP);
  assert.ok(l.kind === "fit");
  assert.equal(l.rows, 3);
  const u = used(l);
  assert.ok(Math.abs(u.w - 2400) < 0.5 && Math.abs(u.h - 560) < 0.5, JSON.stringify(u));
});

test("the tiles fill at least one side of the area (they grow to use the space)", () => {
  for (const [w, h] of [[2400, 560], [660, 2300], [1200, 300]] as const) {
    for (const n of [2, 5, 12, 16, 24, 40]) {
      const l = gridLayout(n, w, h, GAP);
      if (l.kind !== "fit") continue;
      const u = used(l);
      assert.ok(Math.abs(u.w - w) < 0.5 || Math.abs(u.h - h) < 0.5, `${w}x${h} n=${n} ${JSON.stringify(u)}`);
    }
  }
});

test("lying: a huge library scrolls sideways, banners never under the touch size", () => {
  const l = gridLayout(300, 2400, 560, GAP);
  assert.equal(l.kind, "scroll");
  if (l.kind === "scroll") {
    assert.equal(l.axis, "x");
    assert.ok(l.rows >= 2);
    assert.ok(l.cellH >= MIN_TOUCH);
  }
});

test("standing: as many rows as fit, all cells touchable", () => {
  const l = gridLayout(14, 660, 2300, GAP);
  assert.equal(l.kind, "fit");
  if (l.kind === "fit") {
    assert.ok(l.cols * l.rows >= 14);
    assert.ok(l.cellH >= MIN_TOUCH);
  }
});

test("standing: too many scrolls up and down", () => {
  const l = gridLayout(500, 660, 2300, GAP);
  assert.equal(l.kind, "scroll");
  if (l.kind === "scroll") {
    assert.equal(l.axis, "y");
    assert.ok(l.cols >= 1 && l.cellH >= MIN_TOUCH);
  }
});

test("empty or unmeasured: a harmless 1x1", () => {
  assert.deepEqual(gridLayout(0, 100, 100, 10), { kind: "fit", cols: 1, rows: 1, cellW: 0, cellH: 0 });
  assert.deepEqual(gridLayout(5, 0, 0, 10), { kind: "fit", cols: 1, rows: 1, cellW: 0, cellH: 0 });
});

test("fit cells stay landscape banners and inside the area", () => {
  for (const [w, h] of [[2400, 560], [660, 2300], [360, 600], [1200, 300]] as const) {
    for (const n of [1, 2, 3, 5, 12, 24, 40]) {
      const l = gridLayout(n, w, h, GAP);
      if (l.kind !== "fit") continue;
      const a = l.cellW / l.cellH;
      assert.ok(a >= MIN_ASPECT - 0.01 && a <= MAX_ASPECT + 0.01, `${w}x${h} n=${n} aspect ${a}`);
      assert.ok(l.cellH >= MIN_TOUCH);
      const u = used(l);
      assert.ok(u.w <= w + 0.5 && u.h <= h + 0.5, `${w}x${h} n=${n}`);
      assert.ok(l.cols * l.rows >= n);
    }
  }
});

test("1 to 3 games: landscape banners, not stretched cells", () => {
  const one = gridLayout(1, 660, 2300, GAP);
  assert.ok(one.kind === "fit" && one.cellW / one.cellH >= MIN_ASPECT - 0.01 && one.cellW <= 660);
  const three = gridLayout(3, 660, 2300, GAP);
  assert.ok(three.kind === "fit" && three.cellW > three.cellH);
  const lying = gridLayout(1, 2384, 560, GAP);
  assert.ok(lying.kind === "fit" && lying.cellW < 2384 && lying.cellW / lying.cellH <= MAX_ASPECT + 0.01);
});

test("scroll banners keep a banner shape too", () => {
  for (const l of [gridLayout(300, 2400, 560, GAP), gridLayout(500, 660, 2300, GAP)]) {
    assert.equal(l.kind, "scroll");
    if (l.kind === "scroll") assert.ok(l.cellW / l.cellH >= MIN_ASPECT && l.cellW / l.cellH <= MAX_ASPECT);
  }
});
