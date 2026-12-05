// Lunes (Moons): the orbit's order, the swap, turning (finger, momentum, settle) and the rotate buttons' place. Pure,
// so it is tested; the geometry itself is orbit.ts.
//
// "offset" is in places (a float while turning, a whole number at rest). Moons are drawn at `offset - PHASE`, so at
// rest no place sits on the gate (u = 0): the two places either side of it are half a spacing away, every moon on the
// conveyor fully shown, and the gap across the gate is the normal gap.
import { centerRect, moonRect, overlap, pointAt, type OrbitPlan, type Rect } from "../orbit.ts";

export const PHASE = 0.5;
/** Rotate buttons: a touch target on the device. */
export const TURN_BTN = 64;
/** Longest glide (ms): momentum and settle in one decelerating move that lands on a place. */
export const GLIDE_MS = 400;
/** A flick never carries the orbit further than this many places. */
export const MAX_THROW = 8;

/**
 * The games around the centre, in their order on the orbit. Keeps the previous order for games still there (so a swap
 * stays a swap and a hub update does not shuffle the orbit), drops the centre and games gone, and puts games new to the
 * orbit (installed, unhidden, or the old centre when it disappeared) at their list position.
 */
export function ringOrder(ids: readonly string[], centre: string, prev?: readonly string[]): string[] {
  const present = new Set(ids);
  const have = new Set<string>();
  const out: string[] = [];
  for (const id of prev ?? []) {
    if (id === centre || !present.has(id) || have.has(id)) continue;
    out.push(id);
    have.add(id);
  }
  if (out.length === present.size - (present.has(centre) ? 1 : 0)) return out;
  ids.forEach((id, i) => {
    if (id === centre || have.has(id)) return;
    // After the nearest game before it in the list that is already on the orbit, else first.
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(ids[j]!);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, id);
    have.add(id);
  });
  return out;
}

/** Tapping a moon: it takes the centre and the old centre takes its place on the orbit; nothing else moves. */
export function swapCentre(order: readonly string[], centre: string, moon: string): string[] {
  return order.map((id) => (id === moon ? centre : id));
}

/** The offset folded into [0, n) (positions repeat every n places); 0 when there is nothing to turn or it is garbage. */
export function normOffset(offset: number | undefined, n: number): number {
  if (!(n > 0) || offset === undefined || !Number.isFinite(offset)) return 0;
  const v = offset % n;
  return v < 0 ? v + n : v;
}

/** How far through the library the orbit is, in [0, 1). */
export const progressOf = (offset: number, n: number): number => (n > 0 ? normOffset(offset, n) / n : 0);

/** Arc length between two places: the ring spreads `n` moons evenly, the conveyor has `slots` places. */
export const placeSpacing = (plan: OrbitPlan, n: number): number =>
  n <= 0 || plan.slots <= 0 ? 0 : plan.length / (n <= plan.slots - 1 ? n : plan.slots);

/** Arc moved between two finger readings, the short way round (the finger never jumps half an orbit in a frame). */
export function arcDelta(from: number, to: number, length: number): number {
  if (!(length > 0)) return 0;
  let d = (to - from) % length;
  if (d > length / 2) d -= length;
  else if (d <= -length / 2) d += length;
  return d;
}

/**
 * The finger moved (dx, dy) px while holding the orbit at arc `u`: the arc it carries the orbit along (clockwise > 0) is
 * that movement projected on the orbit's direction at `u`. Never more than the finger moved, wherever the finger is
 * (across the centre game too), so the moons follow the finger and never spin ahead of it.
 */
export function dragArc(plan: OrbitPlan, u: number, dx: number, dy: number): number {
  if (!(plan.length > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
  const [x0, y0] = pointAt(plan, u - 1);
  const [x1, y1] = pointAt(plan, u + 1);
  const len = Math.hypot(x1 - x0, y1 - y0);
  return len > 0 ? (dx * (x1 - x0) + dy * (y1 - y0)) / len : 0;
}

/** The finger moved the orbit `du` px of arc clockwise: moons follow it, so the offset goes back by du / spacing. */
export const dragPlaces = (du: number, spacing: number): number => (spacing > 0 ? -du / spacing : 0);

/** Places per ms from the finger's recent readings (the last `window` ms before the latest one). */
export function velocityOf(samples: readonly { t: number; offset: number }[], window = 100): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i]!.t > window) break;
    first = samples[i]!;
  }
  const dt = last.t - first.t;
  return dt > 0 ? (last.offset - first.offset) / dt : 0;
}

export interface Glide {
  from: number;
  to: number;
  ms: number;
}

/**
 * Release with a velocity (places per ms): the place it comes to rest on. The glide eases out with a cubic
 * (initial speed 3 * distance / GLIDE_MS), so carrying the finger's speed means going v * GLIDE_MS / 3 further.
 */
export function releaseGlide(offset: number, v: number): Glide {
  const throwBy = Math.max(-MAX_THROW, Math.min(MAX_THROW, Number.isFinite(v) ? (v * GLIDE_MS) / 3 : 0));
  const to = Math.round(offset + throwBy);
  return { from: offset, to, ms: glideMs(to - offset) };
}

/** A short move settles quicker; never past GLIDE_MS. */
export const glideMs = (distance: number): number => Math.round(Math.min(GLIDE_MS, 180 + 220 * Math.min(1, Math.abs(distance))));

/** Where the glide is `t` ms in (cubic ease-out: fast first, the speed decaying every frame), and whether it is over. */
export function glideAt(g: Glide, t: number): { offset: number; done: boolean } {
  if (!(g.ms > 0) || t >= g.ms) return { offset: g.to, done: true };
  const x = Math.max(0, t) / g.ms;
  return { offset: g.from + (g.to - g.from) * (1 - (1 - x) ** 3), done: false };
}

/** Wheel: pixels of scroll per place (a mouse notch is ~100 px). */
export const WHEEL_PX = 90;

/**
 * Where the two rotate buttons go: a mirrored pair (the bottom corners, the top ones, beside the centre, then anywhere)
 * where a TURN_BTN square never meets the centre nor any moon anywhere on the orbit. Null when no pair is free (a few
 * odd small boxes, never the Xeneon): then there are no buttons, the drag and the wheel still turn the orbit.
 */
export function turnSpots(plan: OrbitPlan, size = TURN_BTN): { prev: { x: number; y: number }; next: { x: number; y: number } } | null {
  const inset = 4;
  const half = size / 2;
  const ys = [plan.h - inset - half, inset + half];
  const c = centerRect(plan);
  const step = 4;
  const moons: Rect[] = [];
  if (plan.length > 0) for (let u = 0; u < plan.length; u += step) {
    const [x, y] = pointAt(plan, u);
    // Grown by a step: a moon between two samples is at most that far from one of them.
    const r = moonRect(plan, x, y);
    moons.push({ x0: r.x0 - step, x1: r.x1 + step, y0: r.y0 - step, y1: r.y1 + step });
  }
  const free = (x: number, y: number) => {
    const b: Rect = { x0: x - half, x1: x + half, y0: y - half, y1: y + half };
    if (b.x0 < 0 || b.y0 < 0 || b.x1 > plan.w || b.y1 > plan.h) return false;
    return !overlap(b, c) && !moons.some((r) => overlap(b, r));
  };
  const cx = plan.w / 2;
  const pair = (y: number, d: number) => (free(cx - d, y) && free(cx + d, y) ? { prev: { x: cx - d, y }, next: { x: cx + d, y } } : null);
  // The corners first (bottom, then top)...
  for (const y of ys) {
    const p = pair(y, plan.w / 2 - inset - half);
    if (p) return p;
  }
  // ...else either side of the centre game (lying) or across the middle of the orbit (standing), as close in as fits.
  // ...else any mirrored pair at all (rare: small boxes).
  const rows = [plan.center.y, plan.ellipse.cy];
  for (let y = half + inset; y <= plan.h - inset - half; y += 16) rows.push(y);
  for (const y of rows) {
    for (let d = half + inset; d <= plan.w / 2 - inset - half; d += 8) {
      const p = pair(y, d);
      if (p) return p;
    }
  }
  return null;
}
