import assert from "node:assert/strict";
import { test } from "node:test";
import { centerRect, moonRect, overlap, placeMoons, planOrbit, pointAt, nearestArc } from "../../../modules/edgeplay/orbit.ts";
import {
  arcDelta,
  dragArc,
  dragPlaces,
  GLIDE_MS,
  glideAt,
  glideMs,
  MAX_THROW,
  normOffset,
  PHASE,
  placeSpacing,
  progressOf,
  releaseGlide,
  ringOrder,
  swapCentre,
  TURN_BTN,
  turnSpots,
  velocityOf,
} from "../../../modules/edgeplay/views/moonmath.ts";

const SIZES: [number, number][] = [
  [2560, 620],
  [1920, 520],
  [1280, 360],
  [720, 2460],
  [600, 1600],
  [360, 900],
  [900, 360],
];

test("nearestArc: a finger on (or just off) the orbit grabs that place", () => {
  for (const [w, h] of SIZES) {
    const plan = planOrbit(w, h);
    if (plan.fallback) continue;
    const e = plan.ellipse;
    for (let k = 0; k < 40; k++) {
      const u = (plan.length * k) / 40;
      const [x, y] = pointAt(plan, u);
      assert.ok(Math.abs(arcDelta(u, nearestArc(plan, x, y), plan.length)) < 3, `${w}x${h} u=${u}`);
      // A few px outside the orbit, away from its centre.
      const n = Math.hypot(x - e.cx, y - e.cy) || 1;
      const off = nearestArc(plan, x + ((x - e.cx) / n) * 6, y + ((y - e.cy) / n) * 6);
      assert.ok(Math.abs(arcDelta(u, off, plan.length)) < 12, `${w}x${h} u=${u} off`);
    }
    assert.equal(nearestArc(plan, Number.NaN, 3), 0);
  }
  assert.equal(nearestArc(planOrbit(0, 0), 10, 10), 0);
});

/** Feeds a straight finger move of `steps` x (sx, sy) px from (x, y) the way Moons does; returns the arc carried. */
function swipe(plan: ReturnType<typeof planOrbit>, x: number, y: number, sx: number, sy: number, steps: number): number {
  let u = nearestArc(plan, x, y);
  let total = 0;
  for (let i = 0; i < steps; i++) {
    const du = dragArc(plan, u, sx, sy);
    u = (u + du) % plan.length;
    total += du;
  }
  return total;
}

test("a swipe across the centre game moves the orbit by the finger's travel, not half an orbit", () => {
  for (const [w, h] of [[2560, 720], [2371, 560], [1280, 560], [720, 2560], [639, 2214]] as [number, number][]) {
    const plan = planOrbit(w, h);
    if (plan.fallback) continue;
    const c = plan.center;
    const spacing = placeSpacing(plan, 200);
    // 150 px through the centre game: horizontal, vertical and diagonal, both ways, in 10 px moves.
    for (const [sx, sy] of [[10, 0], [-10, 0], [0, 10], [0, -10], [7, 7], [-7, 7]] as [number, number][]) {
      const moved = swipe(plan, c.x - sx * 7.5, c.y - sy * 7.5, sx, sy, 15);
      assert.ok(Math.abs(moved) <= 150 + 1e-6, `${w}x${h} (${sx},${sy}): ${moved} px of arc`);
      assert.ok(Math.abs(moved) / spacing < 2, `${w}x${h} (${sx},${sy}): ${moved / spacing} places`);
    }
  }
});

test("dragging along the orbit carries it 1:1", () => {
  const plan = planOrbit(2560, 720);
  // Along the top, left to right, is clockwise on screen: the arc grows by the finger's travel.
  const e = plan.ellipse;
  const moved = swipe(plan, e.cx - 100, e.cy - e.ry, 10, 0, 20);
  assert.ok(Math.abs(moved - 200) < 2, `${moved}`);
  assert.equal(dragArc(plan, 0, Number.NaN, 1), 0);
  assert.equal(dragArc(planOrbit(0, 0), 0, 5, 5), 0);
});
test("ring order: list order without the centre, kept across updates", () => {
  const ids = ["a", "b", "c", "d", "e"];
  assert.deepEqual(ringOrder(ids, "a"), ["b", "c", "d", "e"]);
  assert.deepEqual(ringOrder(ids, "c"), ["a", "b", "d", "e"]);
  // A previous order is kept, even if the list's order changed.
  assert.deepEqual(ringOrder(["e", "d", "c", "b", "a"], "a", ["b", "c", "d", "e"]), ["b", "c", "d", "e"]);
  // A game gone leaves no gap, a new one goes after its list neighbour already on the orbit.
  assert.deepEqual(ringOrder(["a", "b", "x", "c", "e"], "a", ["b", "c", "d", "e"]), ["b", "x", "c", "e"]);
  assert.deepEqual(ringOrder(["x", "a", "b"], "a", ["b"]), ["x", "b"]);
  // The centre gone: the new centre (picked by the caller) leaves the orbit.
  assert.deepEqual(ringOrder(["b", "c", "d"], "b", ["b", "c", "d"]), ["c", "d"]);
  // Duplicates and garbage never show a game twice.
  assert.deepEqual(ringOrder(["a", "b", "c"], "a", ["b", "b", "zz", "c", "a"]), ["b", "c"]);
  assert.deepEqual(ringOrder(["a"], "a", ["b"]), []);
  assert.deepEqual(ringOrder([], "a"), []);
});

test("swap: only the two games change place", () => {
  const order = ["b", "c", "d", "e"];
  const next = swapCentre(order, "a", "d");
  assert.deepEqual(next, ["b", "c", "a", "e"]);
  // Then the new centre (d) swapped with e: a stays where it was.
  assert.deepEqual(swapCentre(next, "d", "e"), ["b", "c", "a", "d"]);
  // ringOrder keeps a swapped order as it is.
  assert.deepEqual(ringOrder(["a", "b", "c", "d", "e"], "d", next), next);
});

test("offset: folded into [0, n), garbage gives 0, progress in [0, 1)", () => {
  assert.equal(normOffset(7, 5), 2);
  assert.equal(normOffset(-1, 5), 4);
  assert.equal(normOffset(-0.25, 4), 3.75);
  assert.equal(normOffset(3, 0), 0);
  assert.equal(normOffset(Number.NaN, 4), 0);
  assert.equal(normOffset(undefined, 4), 0);
  assert.equal(normOffset(Infinity, 4), 0);
  assert.equal(progressOf(0, 8), 0);
  assert.equal(progressOf(2, 8), 0.25);
  assert.equal(progressOf(-2, 8), 0.75);
  assert.equal(progressOf(3, 0), 0);
});

test("dragging: the moons follow the finger by arc length", () => {
  const plan = planOrbit(2560, 620);
  const ring = plan.slots - 2;
  const sp = placeSpacing(plan, ring);
  assert.ok(Math.abs(sp - plan.length / ring) < 1e-9);
  assert.ok(Math.abs(placeSpacing(plan, 500) - plan.length / plan.slots) < 1e-9);
  assert.equal(placeSpacing(plan, 0), 0);
  // Moving the finger one spacing clockwise moves every moon one spacing clockwise.
  const off = 0.3;
  const moved = off + dragPlaces(sp, sp);
  const a = placeMoons(plan, ring, off - PHASE);
  const b = placeMoons(plan, ring, moved - PHASE);
  for (let i = 0; i < ring; i++) {
    const du = arcDelta(a[i]!.u, b[i]!.u, plan.length);
    assert.ok(Math.abs(du - sp) < 1e-6);
  }
  assert.equal(dragPlaces(10, 0), 0);
  // The short way round across the gate.
  assert.equal(arcDelta(plan.length - 5, 5, plan.length), 10);
  assert.equal(arcDelta(5, plan.length - 5, plan.length), -10);
  assert.equal(arcDelta(1, 2, 0), 0);
});

test("at rest, every conveyor place is fully shown and none sits on the gate", () => {
  for (const [w, h] of SIZES) {
    const plan = planOrbit(w, h);
    if (plan.fallback) continue;
    for (const off of [0, 1, 7, 33]) {
      const items = placeMoons(plan, 200, off - PHASE);
      assert.equal(items.length, plan.slots);
      assert.ok(items.every((m) => m.opacity > 0.999), `${w}x${h} offset ${off}`);
      assert.equal(new Set(items.map((m) => m.index)).size, items.length);
    }
    // Offset 0 starts with the first game just past the gate.
    assert.equal(placeMoons(plan, 200, -PHASE)[0]!.index, 0);
  }
});

test("velocity from the recent finger readings", () => {
  assert.equal(velocityOf([]), 0);
  assert.equal(velocityOf([{ t: 5, offset: 1 }]), 0);
  const s = [
    { t: 0, offset: 0 },
    { t: 200, offset: 0 },
    { t: 250, offset: 1 },
    { t: 300, offset: 2 },
  ];
  // Only the last 100 ms count: 2 places in 100 ms.
  assert.equal(velocityOf(s), 0.02);
  assert.equal(velocityOf([{ t: 0, offset: 0 }, { t: 0, offset: 3 }]), 0);
});

test("release: momentum then a stop on a whole place, within 400 ms", () => {
  const still = releaseGlide(2.3, 0);
  assert.equal(still.to, 2);
  assert.ok(still.ms > 0 && still.ms <= GLIDE_MS);
  const flick = releaseGlide(2.3, 0.03); // 3 places per 100 ms
  assert.equal(flick.to, Math.round(2.3 + (0.03 * GLIDE_MS) / 3));
  assert.ok(flick.ms <= GLIDE_MS);
  assert.equal(releaseGlide(0, -1).to, -MAX_THROW);
  assert.equal(releaseGlide(0, 1).to, MAX_THROW);
  assert.equal(releaseGlide(1.6, Number.NaN).to, 2);
  for (const d of [0, 0.2, 1, 5, 40]) assert.ok(glideMs(d) <= GLIDE_MS && glideMs(d) > 0);

  // The glide starts at its origin, keeps going the same way while slowing every frame, lands exactly.
  const g = { from: 0.4, to: 4, ms: 400 };
  assert.equal(glideAt(g, 0).offset, 0.4);
  let prev = 0.4;
  let prevStep = Infinity;
  for (let t = 16; t < 400; t += 16) {
    const { offset, done } = glideAt(g, t);
    assert.equal(done, false);
    assert.ok(offset > prev);
    assert.ok(offset - prev < prevStep + 1e-12, "decelerates");
    prevStep = offset - prev;
    prev = offset;
  }
  assert.deepEqual(glideAt(g, 400), { offset: 4, done: true });
  assert.deepEqual(glideAt(g, 9999), { offset: 4, done: true });
  assert.deepEqual(glideAt({ from: 1, to: 3, ms: 0 }, 0), { offset: 3, done: true });
});

test("rotate buttons: two touch targets that never meet a moon nor the centre", () => {
  // The Xeneon lying and standing (and halves of it) always have room; a few odd small boxes may not (no buttons there).
  const must = new Set(["2560x720", "720x2560", "2560x620", "720x2460", "1920x520", "1280x360", "600x1600", "360x900", "1280x400"]);
  for (const [w, h] of [...SIZES, [2560, 720], [720, 2560], [1280, 400], [760, 500]] as [number, number][]) {
    const plan = planOrbit(w, h);
    if (plan.fallback) continue;
    const s = turnSpots(plan);
    if (!s) {
      assert.ok(!must.has(`${w}x${h}`), `${w}x${h}: no room for the rotate buttons`);
      continue;
    }
    const c = centerRect(plan);
    for (const p of [s.prev, s.next]) {
      const b = { x0: p.x - TURN_BTN / 2, x1: p.x + TURN_BTN / 2, y0: p.y - TURN_BTN / 2, y1: p.y + TURN_BTN / 2 };
      assert.ok(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= w && b.y1 <= h);
      assert.ok(!overlap(b, c));
      for (let u = 0; u < plan.length; u += 1) {
        const [x, y] = pointAt(plan, u);
        assert.ok(!overlap(b, moonRect(plan, x, y)), `${w}x${h}: a moon at u=${u} meets a button`);
      }
    }
    assert.ok(s.prev.x < s.next.x);
  }
});
