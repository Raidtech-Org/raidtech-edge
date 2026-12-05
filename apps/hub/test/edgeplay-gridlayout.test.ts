import assert from "node:assert/strict";
import { test } from "node:test";
import { BANNER_ASPECT, gridLayout, MIN_TOUCH } from "../../../modules/edgeplay/views/gridlayout.ts";

test("lying: a small library fits in at most two rows", () => {
  for (const n of [1, 2, 3, 12, 24]) {
    const l = gridLayout(n, 2400, 560, 16);
    assert.equal(l.kind, "fit", String(n));
    if (l.kind === "fit") {
      assert.ok(l.rows <= 2 && l.cols * l.rows >= n, String(n));
      assert.ok(l.cellH >= MIN_TOUCH);
    }
  }
});

test("lying: a huge library scrolls sideways in two rows, banners never under the touch size", () => {
  const l = gridLayout(300, 2400, 560, 16);
  assert.equal(l.kind, "scroll");
  if (l.kind === "scroll") {
    assert.equal(l.axis, "x");
    assert.equal(l.rows, 2);
    assert.ok(l.cellH >= MIN_TOUCH);
  }
});

test("standing: as many rows as fit, all cells touchable", () => {
  const l = gridLayout(14, 660, 2300, 16);
  assert.equal(l.kind, "fit");
  if (l.kind === "fit") {
    assert.ok(l.cols * l.rows >= 14);
    assert.ok(l.cellH >= MIN_TOUCH);
  }
});

test("standing: too many scrolls up and down", () => {
  const l = gridLayout(500, 660, 2300, 16);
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

test("fit cells always keep the banner shape and stay inside the area", () => {
  for (const [w, h] of [[2400, 560], [660, 2300], [360, 600], [1200, 300]] as const) {
    for (const n of [1, 2, 3, 5, 12, 24, 40]) {
      const l = gridLayout(n, w, h, 16);
      if (l.kind !== "fit") continue;
      assert.ok(Math.abs(l.cellW / l.cellH - BANNER_ASPECT) < 0.01, `${w}x${h} n=${n}`);
      assert.ok(l.cellH >= MIN_TOUCH);
      assert.ok(l.cols * l.cellW + (l.cols - 1) * 16 <= w + 0.5, `${w}x${h} n=${n} width`);
      assert.ok(l.rows * l.cellH + (l.rows - 1) * 16 <= h + 0.5, `${w}x${h} n=${n} height`);
      assert.ok(l.cols * l.rows >= n);
    }
  }
});

test("1 to 3 games: landscape banners, not stretched cells", () => {
  const one = gridLayout(1, 660, 2300, 16);
  assert.ok(one.kind === "fit" && Math.abs(one.cellW / one.cellH - BANNER_ASPECT) < 0.01 && one.cellW <= 660);
  const three = gridLayout(3, 660, 2300, 16);
  assert.ok(three.kind === "fit" && three.cellW > three.cellH);
  const lying = gridLayout(1, 2384, 560, 16);
  assert.ok(lying.kind === "fit" && lying.cellW < 2384 && lying.cellW > lying.cellH);
});

test("scroll banners keep the banner shape too", () => {
  for (const l of [gridLayout(300, 2400, 560, 16), gridLayout(500, 660, 2300, 16)]) {
    assert.equal(l.kind, "scroll");
    if (l.kind === "scroll") assert.ok(Math.abs(l.cellW / l.cellH - BANNER_ASPECT) < 0.01);
  }
});