import assert from "node:assert/strict";
import { test } from "node:test";
import { gridLayout, MIN_TOUCH } from "../../../modules/edgeplay/views/gridlayout.ts";

test("lying: a small library fits in at most two rows", () => {
  for (const n of [1, 2, 3, 12, 24]) {
    const l = gridLayout(n, 2400, 560, 16);
    assert.equal(l.kind, "fit", String(n));
    if (l.kind === "fit") {
      assert.ok(l.rows <= 2 && l.cols * l.rows >= n, String(n));
      assert.ok((560 - (l.rows - 1) * 16) / l.rows >= MIN_TOUCH);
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
    assert.ok((2300 - (l.rows - 1) * 16) / l.rows >= MIN_TOUCH);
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
  assert.deepEqual(gridLayout(0, 100, 100, 10), { kind: "fit", cols: 1, rows: 1 });
  assert.deepEqual(gridLayout(5, 0, 0, 10), { kind: "fit", cols: 1, rows: 1 });
});
