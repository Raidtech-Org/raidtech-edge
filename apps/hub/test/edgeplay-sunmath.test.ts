import assert from "node:assert/strict";
import { test } from "node:test";
import { DOCK_H, LABEL_H, sunriseLayout, TOUCH, type SunLayout } from "../../../modules/edgeplay/views/sunmath.ts";

const GAP = 16;
const SIZES: Array<[number, number]> = [
  [2384, 600],
  [2560, 720],
  [1280, 330],
  [900, 500],
  [660, 2300],
  [720, 2460],
  [360, 640],
  [400, 800],
];

type Rect = { l: number; t: number; r: number; b: number };
const overlap = (a: Rect, b: Rect) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
const sunRect = (L: SunLayout): Rect => ({ l: L.sun.x - L.sun.r, t: L.sun.y - L.sun.r, r: L.sun.x + L.sun.r, b: L.sun.y });
const arrowRect = (p: { x: number; y: number }): Rect => ({ l: p.x - TOUCH / 2, t: p.y - TOUCH / 2, r: p.x + TOUCH / 2, b: p.y + TOUCH / 2 });
/** A small half-sun with its name under it. */
const smallRect = (L: SunLayout, j: number): Rect => {
  const s = L.slot(j)!;
  return { l: s.x - L.d / 2, t: s.y - L.d / 2, r: s.x + L.d / 2, b: s.y + LABEL_H };
};
const visibleSlots = (L: SunLayout) => {
  const out: number[] = [];
  for (let j = -L.reach.before; j <= L.reach.after; j++) if (j !== 0 && L.slot(j)?.visible) out.push(j);
  return out;
};

test("lying: the big sun rises under the dock, small suns left and right on the same horizon", () => {
  const L = sunriseLayout(2384, 600, GAP);
  assert.equal(L.standing, false);
  assert.ok(L.sun.y - L.sun.r >= DOCK_H + GAP - 0.5);
  assert.ok(L.sun.y + LABEL_H <= 600);
  const right = L.slot(1)!;
  const left = L.slot(-1)!;
  assert.ok(right.x > L.sun.x + L.sun.r && left.x < L.sun.x - L.sun.r);
  assert.equal(right.y, L.sun.y);
  assert.ok(visibleSlots(L).length >= 4, "a few games on each side on the Xeneon");
});

test("standing: the games after the selected one wait in rows below the horizon", () => {
  const L = sunriseLayout(720, 2460, GAP);
  assert.equal(L.standing, true);
  assert.equal(L.slot(-1), null);
  const a = L.slot(1)!;
  assert.ok(a.y - L.d / 2 > L.sun.y);
  assert.ok(visibleSlots(L).length >= 9);
});

test("small half-suns are touch targets and nothing overlaps or leaves the stage", () => {
  for (const [W, H] of SIZES) {
    const L = sunriseLayout(W, H, GAP);
    const tag = `${W}x${H}`;
    assert.ok(L.d / 2 >= TOUCH - 0.01, tag);
    const sun = sunRect(L);
    const fixed = [sun, arrowRect(L.prev), arrowRect(L.next), { l: 0, t: 0, r: W, b: DOCK_H }];
    assert.ok(!overlap(sun, arrowRect(L.prev)) && !overlap(sun, arrowRect(L.next)), `${tag} sun vs arrows`);
    const js = visibleSlots(L);
    const rects = js.map((j) => smallRect(L, j));
    rects.forEach((a, i) => {
      assert.ok(a.l >= -0.5 && a.r <= W + 0.5 && a.t >= -0.5 && a.b <= H + 0.5, `${tag} slot ${js[i]} inside`);
      fixed.forEach((f, k) => assert.ok(!overlap(a, f), `${tag} slot ${js[i]} vs fixed ${k}`));
      rects.forEach((b, m) => m > i && assert.ok(!overlap(a, b), `${tag} slots ${js[i]} ${js[m]}`));
    });
  }
});

test("one more slot beyond the visible ones exists, invisible, to glide in", () => {
  const L = sunriseLayout(2384, 600, GAP);
  const s = L.slot(L.reach.after)!;
  assert.equal(s.visible, false);
  assert.equal(L.slot(L.reach.after - 1)!.visible, true);
});

test("a swipe moves one game per small sun width", () => {
  const L = sunriseLayout(2384, 600, GAP);
  assert.equal(L.spacing, L.d + GAP);
});
