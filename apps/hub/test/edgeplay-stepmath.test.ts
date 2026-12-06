import assert from "node:assert/strict";
import { test } from "node:test";
import { ARROW, carouselLayout, clampIndex, horizonLayout, MAX_SWIPE, slotOffsets, stepIndex, swipeStep, swipeSteps, type StepLayout } from "../../../modules/edgeplay/views/stepmath.ts";

const SIZES: Array<[number, number]> = [
  [2560, 600],
  [1280, 330],
  [720, 2300],
  [360, 640],
  [400, 800],
  [900, 500],
];

test("index steps stop at the ends and survive garbage", () => {
  assert.equal(stepIndex(0, -1, 5), 0);
  assert.equal(stepIndex(4, 1, 5), 4);
  assert.equal(stepIndex(2, 1, 5), 3);
  assert.equal(clampIndex(9, 3), 2);
  assert.equal(clampIndex(-3, 3), 0);
  assert.equal(clampIndex(Number.NaN, 3), 0);
  assert.equal(clampIndex(2, 0), 0);
});

test("swipe: along the span steps, a tap or a cross swipe does not", () => {
  assert.equal(swipeStep(-120, 10, false), 1);
  assert.equal(swipeStep(120, 10, false), -1);
  assert.equal(swipeStep(10, -120, true), 1);
  assert.equal(swipeStep(10, 120, true), -1);
  assert.equal(swipeStep(5, 3, false), 0);
  assert.equal(swipeStep(-60, 200, false), 0);
  assert.equal(swipeStep(200, -60, true), 0);
});

test("one swipe moves as many games as it travelled, more when flicked", () => {
  // Slow drag (1 s): by distance only.
  assert.equal(swipeSteps(-300, 0, 1000, false, 300), 1);
  assert.equal(swipeSteps(-900, 0, 1000, false, 300), 3);
  assert.equal(swipeSteps(900, 0, 1000, false, 300), -3);
  assert.equal(swipeSteps(0, -900, 1000, true, 300), 3);
  // A short drag still moves one; a tap or a cross swipe moves none.
  assert.equal(swipeStep(-60, 0, false), 1);
  assert.equal(swipeSteps(-60, 0, 1000, false, 300), 1);
  assert.equal(swipeSteps(5, 3, 100, false, 300), 0);
  assert.equal(swipeSteps(-60, 200, 100, false, 300), 0);
  // A quick flick of the same length goes further.
  assert.ok(swipeSteps(-300, 0, 120, false, 300) > swipeSteps(-300, 0, 1000, false, 300));
  // Never more than MAX_SWIPE, nor a crazy number from a 0 ms event.
  assert.equal(swipeSteps(-5000, 0, 0, false, 300), MAX_SWIPE);
});

test("offsets grow by the half sizes plus the gap and end one slot beyond reach", () => {
  const o = slotOffsets((k) => (k === 0 ? 100 : 60), 10, 400);
  assert.equal(o[0], 0);
  assert.equal(o[1], 90);
  assert.equal(o[2], 160);
  assert.ok(o[o.length - 1]! > 400);
  assert.ok(o[o.length - 2]! <= 400);
  assert.deepEqual(slotOffsets(() => 50, 5, -1), [0]);
});

function noOverlap(L: StepLayout, scaleOf: (k: number) => number, label: string) {
  const along = (k: number) => (L.standing ? L.ch : L.cw) * scaleOf(k);
  for (let j = -6; j < 6; j++) {
    const a = L.slot(j);
    const b = L.slot(j + 1);
    const ua = L.standing ? a.y : a.x;
    const ub = L.standing ? b.y : b.x;
    const min = (along(Math.abs(j)) + along(Math.abs(j + 1))) / 2;
    if (a.visible && b.visible) assert.ok(ub - ua >= min - 0.01, `${label} slots ${j}/${j + 1} overlap`);
  }
}

test("carousel: slots never overlap, stay on screen, selected is the middle", () => {
  for (const [w, h] of SIZES) {
    const L = carouselLayout(w, h, 14);
    const s0 = L.slot(0);
    assert.ok(s0.visible && s0.scale === 1, `${w}x${h}`);
    noOverlap(L, (k) => (k === 0 ? 1 : k === 1 ? 0.64 : 0.44), `${w}x${h}`);
    for (let j = -8; j <= 8; j++) {
      const s = L.slot(j);
      if (!s.visible) continue;
      assert.ok(s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h, `${w}x${h} slot ${j} on screen`);
    }
    assert.ok(L.prev.x >= ARROW / 2 - 0.01 && L.prev.y >= ARROW / 2 - 0.01);
  }
});

test("horizon: satellites never overlap, stay on the orbit and above the planet", () => {
  for (const [w, h] of SIZES) {
    const L = horizonLayout(w, h, 14);
    const label = `${w}x${h}`;
    assert.ok(L.slot(0).visible, label);
    noOverlap(L, (k) => (k === 0 ? 1 : 0.62), label);
    for (let j = -12; j <= 12; j++) {
      const s = L.slot(j);
      const d = Math.hypot(s.x - L.cx, s.y - L.cy);
      assert.ok(Math.abs(d - L.R) < 0.5, `${label} slot ${j} on the orbit`);
      assert.ok(d > L.planetR, `${label} slot ${j} above the planet`);
      if (s.visible) assert.ok(s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h, `${label} slot ${j} on screen`);
    }
    // symmetric about the zenith
    const a = L.slot(2);
    const b = L.slot(-2);
    if (L.standing) assert.ok(Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y + b.y - h) < 0.01, label);
    else assert.ok(Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x + b.x - w) < 0.01, label);
  }
});

test("1 and 2 games: slot 0 is always visible and the layout is finite", () => {
  for (const [w, h] of SIZES) {
    for (const L of [carouselLayout(w, h, 14), horizonLayout(w, h, 14)]) {
      const s = L.slot(0);
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && s.visible);
      assert.ok(L.cw > 0 && L.ch > 0);
    }
  }
  // not measured yet
  assert.ok(Number.isFinite(horizonLayout(0, 0, 0).slot(1).x));
  assert.ok(Number.isFinite(carouselLayout(0, 0, 0).slot(1).x));
});
