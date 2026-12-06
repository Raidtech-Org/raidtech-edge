// Carousel (and the sunrise view's stepping and swipes): index stepping, swipe reading and the position of every slot. Pure, so it is tested.
//
// Both views lay their games out along one axis ("span": x when lying, y when standing). Slot 0 is the selected game
// at the middle of the span, slot +-k the k-th game after / before it. A slot's offset along the span comes from the
// sizes of the two covers it sits between, so covers never overlap whatever the screen.

export const COVER_ASPECT = 2 / 3;
/** Side arrows and the Play button: a touch target on the device. */
export const ARROW = 64;
/** Height (lying) or width (standing, narrow screens shrink it) the name, facts and Play need. */
export const DOCK = 140;

export const clampIndex = (i: number, n: number): number => (n <= 0 ? 0 : Math.min(n - 1, Math.max(0, Math.round(i) || 0)));
/** One game further (dir 1) or back (dir -1), stopping at the ends. */
export const stepIndex = (i: number, dir: number, n: number): number => clampIndex(i + dir, n);

/** Moving along the span by at least this far (px) is a swipe, not a tap. */
export const SWIPE_MIN = 48;
export const TAP_SLOP = 12;

/** +1 (next game) when the finger went toward the start of the span axis, -1 the other way, 0 for a tap or a cross swipe. */
export function swipeStep(dx: number, dy: number, standing: boolean, min = SWIPE_MIN): -1 | 0 | 1 {
  const along = standing ? dy : dx;
  const across = standing ? dx : dy;
  if (Math.abs(along) < min || Math.abs(along) < Math.abs(across)) return 0;
  return along < 0 ? 1 : -1;
}

/** Most games one swipe can move. */
export const MAX_SWIPE = 30;

/**
 * How many games a swipe moves, signed like swipeStep: one per `spacing` px the finger travelled along the span, plus
 * a boost for a quick flick (speed above 1 px/ms), so one swipe can cross a whole library. 0 for a tap.
 */
export function swipeSteps(dx: number, dy: number, ms: number, standing: boolean, spacing: number): number {
  const dir = swipeStep(dx, dy, standing);
  if (!dir) return 0;
  const dist = Math.abs(standing ? dy : dx);
  const speed = dist / Math.max(16, ms);
  const byDistance = spacing > 0 ? Math.round(dist / spacing) : 1;
  const byFlick = Math.round(Math.max(0, speed - 1) * 5);
  return dir * Math.min(MAX_SWIPE, Math.max(1, byDistance + byFlick));
}

/**
 * Offsets (px from the middle of slot 0) of slots 0, 1, 2... `sizeAt(k)` is the extent along the span of the cover at
 * slot k. Stops after the first slot beyond `reach`, so one more than the visible ones exists to glide in.
 */
export function slotOffsets(sizeAt: (k: number) => number, gap: number, reach: number): number[] {
  const out = [0];
  for (let k = 0; out[k]! <= reach && out.length < 200; k++) {
    const step = (sizeAt(k) + sizeAt(k + 1)) / 2 + gap;
    if (!(step > 0)) break;
    out.push(out[k]! + step);
  }
  return out;
}

/** How many slots on each side of the selected one are inside `reach` (the last offset of the array is beyond it). */
export const visibleSides = (offsets: number[], reach: number): number => offsets.filter((o, k) => k > 0 && o <= reach).length;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Slot {
  /** Centre of the slot in the stage (px). */
  x: number;
  y: number;
  /** Size of the cover relative to the selected one. */
  scale: number;
  /** Inside the stage (a slot beyond reach waits invisible to glide in). */
  visible: boolean;
}

export interface StepLayout {
  standing: boolean;
  /** Selected cover size (screen px, portrait). */
  cw: number;
  ch: number;
  offsets: number[];
  reach: number;
  /** Where the arrows' centres go: previous, next. */
  prev: { x: number; y: number };
  next: { x: number; y: number };
  slot(j: number): Slot;
}

/** Opacity of a cover k places from the middle (0 when out of the stage). */
const alphaOf = (L: StepLayout, k: number): number => (!L.slot(k).visible ? 0 : k === 0 ? 1 : k === 1 ? 0.92 : 0.6);

/**
 * A cover at a fractional place t (0 = the middle, 1.5 = halfway between the first and second on the right): position,
 * size and opacity interpolated between the two places, so covers can follow the finger during a drag.
 */
export function slotAt(L: StepLayout, t: number): { x: number; y: number; scale: number; alpha: number } {
  const lo = Math.floor(t);
  const w = t - lo;
  const a = L.slot(lo);
  const b = L.slot(lo + 1);
  const mix = (p: number, q: number) => p + (q - p) * w;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), scale: mix(a.scale, b.scale), alpha: mix(alphaOf(L, Math.abs(lo)), alphaOf(L, Math.abs(lo + 1))) };
}

/** How far (in places) a drag of `along` px has moved the covers: the finger pulls them, and past the ends it resists. */
export function dragPlaces(along: number, spacing: number, idx: number, n: number): number {
  if (!(spacing > 0)) return 0;
  const f = -along / spacing;
  const lo = -idx;
  const hi = n - 1 - idx;
  if (f < lo) return lo - (lo - f) / 3;
  if (f > hi) return hi + (f - hi) / 3;
  return f;
}

/**
 * Where the covers settle when the finger lets go, in places from the selected game: the nearest place to where they
 * were pulled; a swipe of at least SWIPE_MIN px always moves at least one; a quick flick (above 1 px/ms) carries on
 * further. `start` is where the drag began (a glide caught mid-way), `along` the px travelled since then.
 */
export function releaseTarget(pull: number, start: number, along: number, ms: number, idx: number, n: number): number {
  const dir = along < 0 ? 1 : -1;
  let t = Math.round(pull);
  if (Math.abs(along) >= SWIPE_MIN && t === Math.round(start)) t += dir;
  const speed = Math.abs(along) / Math.max(16, ms);
  t += dir * Math.round(Math.max(0, speed - 1) * 5);
  t = Math.max(Math.round(start) - MAX_SWIPE, Math.min(Math.round(start) + MAX_SWIPE, t));
  return Math.max(-idx, Math.min(n - 1 - idx, t));
}

/** How long (ms) the covers take to glide `places` places: quick for one, never over 400 ms. */
export const glideMs = (places: number): number => Math.min(400, 180 + 55 * Math.abs(places));

/** Carousel: the selected cover big in the middle of the area above the dock, smaller covers either side. */
const LEVELS = [1, 0.64, 0.44];
export const levelScale = (k: number): number => LEVELS[Math.min(k, LEVELS.length - 1)]!;

export function carouselLayout(W: number, H: number, gap: number): StepLayout {
  const standing = H > W;
  const regionH = Math.max(1, H - DOCK - gap);
  const A = standing ? regionH : W;
  const B = standing ? W : regionH;
  // Room left for a glow around the running game's cover.
  let ch: number;
  let cw: number;
  if (!standing) {
    ch = Math.max(48, B - 12);
    cw = ch * COVER_ASPECT;
  } else {
    cw = Math.max(32, B * 0.78);
    ch = cw / COVER_ASPECT;
  }
  const su = standing ? ch : cw;
  if (su > A * 0.4) {
    const k = (A * 0.4) / su;
    cw *= k;
    ch *= k;
  }
  const sizeU = (k: number) => (standing ? ch : cw) * levelScale(k);
  const reach = Math.max(0, A / 2 - ARROW - gap - sizeU(1) / 2);
  const offsets = slotOffsets(sizeU, gap, reach);
  const cx = W / 2;
  const cy = regionH / 2;
  const slot = (j: number): Slot => {
    const k = Math.abs(j);
    const u = Math.sign(j) * (offsets[Math.min(k, offsets.length - 1)] ?? 0);
    return {
      x: standing ? cx : cx + u,
      y: standing ? cy + u : cy,
      scale: levelScale(k),
      visible: k < offsets.length && offsets[k]! <= reach,
    };
  };
  return {
    standing,
    cw,
    ch,
    offsets,
    reach,
    prev: standing ? { x: cx, y: ARROW / 2 } : { x: ARROW / 2, y: cy },
    next: standing ? { x: cx, y: regionH - ARROW / 2 } : { x: W - ARROW / 2, y: cy },
    slot,
  };
}
