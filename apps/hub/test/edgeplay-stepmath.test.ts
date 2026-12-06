import assert from "node:assert/strict";
import { test } from "node:test";
import { ARROW, carouselLayout, clampIndex, dragPlaces, glideMs, MAX_SWIPE, releaseTarget, slotAt, slotOffsets, stepIndex, swipeStep, swipeSteps, type StepLayout } from "../../../modules/edgeplay/views/stepmath.ts";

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

test("dragging: covers sit between places, match the places at whole numbers, resist past the ends", () => {
  const L = carouselLayout(2384, 600, 16);
  for (const j of [-2, -1, 0, 1, 2]) {
    const s = slotAt(L, j);
    assert.ok(Math.abs(s.x - L.slot(j).x) < 0.01 && Math.abs(s.scale - L.slot(j).scale) < 0.01, `place ${j}`);
  }
  const half = slotAt(L, 0.5);
  assert.ok(half.x > L.slot(0).x && half.x < L.slot(1).x);
  assert.ok(half.scale < 1 && half.scale > L.slot(1).scale);
  const neg = slotAt(L, -0.5);
  assert.ok(neg.x < L.slot(0).x && neg.x > L.slot(-1).x);
  // finger moves left (negative px): covers move toward the next game (positive places)
  assert.equal(dragPlaces(-300, 300, 2, 10), 1);
  assert.equal(dragPlaces(600, 300, 2, 10), -2);
  // at the first game, pulling back only gives a little
  assert.ok(dragPlaces(600, 300, 0, 10) > -1 && dragPlaces(600, 300, 0, 10) < 0);
  assert.equal(dragPlaces(100, 0, 0, 10), 0);
});

test("release: nearest place, a real swipe moves at least one, a flick goes further, never past the ends", () => {
  // slow drag of 1.6 places to the left: lands on 2
  assert.equal(releaseTarget(1.6, 0, -480, 2000, 3, 20), 2);
  // short but real swipe (60 px, 0.2 place): still one game
  assert.equal(releaseTarget(0.2, 0, -60, 600, 3, 20), 1);
  assert.equal(releaseTarget(-0.2, 0, 60, 600, 3, 20), -1);
  // a tap-sized wiggle goes back
  assert.equal(releaseTarget(0.1, 0, -30, 600, 3, 20), 0);
  // same distance, flicked: further
  assert.ok(releaseTarget(1, 0, -300, 100, 3, 20) > releaseTarget(1, 0, -300, 2000, 3, 20));
  // ends: never before the first game nor after the last
  assert.equal(releaseTarget(-2.5, 0, 900, 50, 3, 20), -3);
  assert.equal(releaseTarget(5, 0, -3000, 50, 17, 20), 2);
  // caught mid-glide at 3.4 and nudged a little: stays on 3
  assert.equal(releaseTarget(3.3, 3.4, 20, 500, 0, 20), 3);
});

test("glides are short for one game and capped at 400 ms", () => {
  assert.ok(glideMs(1) < 300);
  assert.equal(glideMs(12), 400);
  assert.ok(glideMs(0.3) <= glideMs(1));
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

test("1 and 2 games: slot 0 is always visible and the layout is finite", () => {
  for (const [w, h] of SIZES) {
    for (const L of [carouselLayout(w, h, 14)]) {
      const s = L.slot(0);
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && s.visible);
      assert.ok(L.cw > 0 && L.ch > 0);
    }
  }
  // not measured yet
  assert.ok(Number.isFinite(carouselLayout(0, 0, 0).slot(1).x));
});
