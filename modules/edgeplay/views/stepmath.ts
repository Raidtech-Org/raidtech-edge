// Carousel and Horizon: index stepping, swipe reading and the position of every slot. Pure, so it is tested.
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

export interface HorizonLayout extends StepLayout {
  /** Orbit radius and centre (the planet is concentric, smaller). */
  R: number;
  cx: number;
  cy: number;
  planetR: number;
  /** Size (px) of the dock under (lying) or beside (standing) the selected satellite: its depth along the planet axis. */
  dock: number;
}

/** Satellites at this fraction of the selected one's size. */
export const SIDE_SCALE = 0.62;

/**
 * Horizon: a flat arc of satellites above a planet. Lying: the zenith is at the top, the planet fills the bottom and
 * carries the dock. Standing: the span runs down the screen, the planet is on the left, the zenith on the right.
 */
export function horizonLayout(W: number, H: number, gap: number): HorizonLayout {
  const standing = H > W;
  const A = standing ? H : W;
  const B = standing ? W : H;
  const dock = standing ? clamp(B * 0.36, 112, 240) : DOCK;
  const depth = Math.max(40, B - dock - gap * 2 - 8);
  let ch: number;
  let cw: number;
  if (!standing) {
    ch = depth;
    cw = ch * COVER_ASPECT;
  } else {
    cw = depth;
    ch = cw / COVER_ASPECT;
  }
  const su0 = standing ? ch : cw;
  if (su0 > A * 0.4) {
    const k = (A * 0.4) / su0;
    cw *= k;
    ch *= k;
  }
  const su = standing ? ch : cw;
  const sv = standing ? cw : ch;
  const sideU = su * SIDE_SCALE;
  const reach = Math.max(0, A / 2 - ARROW - gap - sideU / 2);
  const drop = Math.min(sv * 0.3, dock * 0.8);
  const R = reach > 0 && drop > 0 ? (reach * reach + drop * drop) / (2 * drop) : 1e6;
  const offsets = slotOffsets((k) => (k === 0 ? su : sideU), gap, reach);
  // Depth of the zenith centre from the far edge (top lying, right standing), and of the orbit centre.
  const zv = gap + sv / 2;
  const cv = zv + R;
  const cx = standing ? B - cv : A / 2;
  const cy = standing ? A / 2 : cv;
  const slot = (j: number): Slot => {
    const k = Math.abs(j);
    const u = Math.sign(j) * (offsets[Math.min(k, offsets.length - 1)] ?? 0);
    const along = Math.asin(clamp(u / R, -1, 1));
    const rise = R * Math.cos(along);
    return {
      x: standing ? cx + rise : cx + u,
      y: standing ? cy + u : cy - rise,
      scale: k === 0 ? 1 : SIDE_SCALE,
      visible: k < offsets.length && offsets[k]! <= reach,
    };
  };
  const z = slot(0);
  return {
    standing,
    cw,
    ch,
    offsets,
    reach,
    R,
    cx,
    cy,
    planetR: R - sv / 2 - 8,
    dock,
    prev: standing ? { x: z.x, y: ARROW / 2 } : { x: ARROW / 2, y: z.y },
    next: standing ? { x: z.x, y: A - ARROW / 2 } : { x: A - ARROW / 2, y: z.y },
    slot,
  };
}
