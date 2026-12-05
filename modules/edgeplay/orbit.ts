// Lunes (Moons) geometry: the selected game in the centre, the others as moons on an ellipse.
// Pure: no DOM. Every number is in px of the view's box. Moons never overlap each other nor
// the centre, at rest or mid-rotation; with more games than fit, the orbit becomes a conveyor
// whose "gate" sits at the bottom of the ellipse (u = 0), where games fade in and out.

export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface OrbitPlan {
  w: number;
  h: number;
  vertical: boolean;
  /** Moon diameter. */
  moon: number;
  /** One-line name plate under each moon. */
  labelW: number;
  labelH: number;
  /** Space between a moon and its name plate. */
  gap: number;
  /** Clearance around every rect (touching counts as overlap). */
  margin: number;
  center: { x: number; y: number; size: number; labelW: number; labelH: number };
  ellipse: { cx: number; cy: number; rx: number; ry: number };
  /** Perimeter of the ellipse (arc length). */
  length: number;
  /** Most moons the orbit holds without overlap; a conveyor of `slots` places beyond that. */
  slots: number;
  /** Too small for an orbit: render a list instead. */
  fallback: boolean;
}

export interface PlacedMoon {
  index: number;
  u: number;
  x: number;
  y: number;
  opacity: number;
}

const SAMPLES = 1440;
const MIN_PHASES = 24;
/** Arc step (px) between checked phases: bounds the between-phase drift to STEP / 2. */
const STEP = 2;
const MAX_SLOTS = 60;
const MIN_MOON = 64;

interface ArcTable {
  cum: Float64Array; // cumulative arc length at sample i (cum[SAMPLES] = length)
  xs: Float64Array;
  ys: Float64Array;
  length: number;
}

const tables = new WeakMap<OrbitPlan, ArcTable>();

function buildTable(e: OrbitPlan["ellipse"]): ArcTable {
  const xs = new Float64Array(SAMPLES + 1);
  const ys = new Float64Array(SAMPLES + 1);
  const cum = new Float64Array(SAMPLES + 1);
  let px = 0;
  let py = 0;
  let total = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    // From the bottom (t = π/2), clockwise on screen (y grows downwards); the last sample closes the loop.
    const t = Math.PI / 2 + (2 * Math.PI * (i % SAMPLES)) / SAMPLES;
    const x = e.cx + e.rx * Math.cos(t);
    const y = e.cy + e.ry * Math.sin(t);
    if (i > 0) total += Math.hypot(x - px, y - py);
    xs[i] = x;
    ys[i] = y;
    cum[i] = total;
    px = x;
    py = y;
  }
  return { cum, xs, ys, length: total };
}

function tableOf(plan: OrbitPlan): ArcTable {
  let t = tables.get(plan);
  if (!t) {
    t = buildTable(plan.ellipse);
    tables.set(plan, t);
  }
  return t;
}

/** Point at arc length `u` from the gate (bottom), clockwise on screen; wraps. */
export function pointAt(plan: OrbitPlan, u: number): [number, number] {
  const { cum, xs, ys, length } = tableOf(plan);
  if (!(length > 0)) return [plan.ellipse.cx, plan.ellipse.cy];
  let v = u % length;
  if (v < 0) v += length;
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= v) lo = mid;
    else hi = mid;
  }
  const c0 = cum[lo]!;
  const seg = cum[hi]! - c0;
  const f = seg > 0 ? (v - c0) / seg : 0;
  const x0 = xs[lo]!;
  const y0 = ys[lo]!;
  return [x0 + (xs[hi]! - x0) * f, y0 + (ys[hi]! - y0) * f];
}

/**
 * Arc length (from the gate, clockwise, in [0, length)) of the orbit point in the direction of (x, y) seen from the
 * ellipse's centre: where a finger at (x, y) sits along the orbit. The centre itself gives 0.
 */
export function arcAt(plan: OrbitPlan, x: number, y: number): number {
  const { cum, length } = tableOf(plan);
  const e = plan.ellipse;
  if (!(length > 0) || !(e.rx > 0) || !(e.ry > 0)) return 0;
  const dx = (x - e.cx) / e.rx;
  const dy = (y - e.cy) / e.ry;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return 0;
  // Samples are evenly spaced in the ellipse parameter t, starting at t = π/2 (the bottom).
  let s = ((Math.atan2(dy, dx) - Math.PI / 2) / (2 * Math.PI)) % 1;
  if (s < 0) s += 1;
  const f = s * SAMPLES;
  const i = Math.min(SAMPLES - 1, Math.floor(f));
  const v = cum[i]! + (cum[i + 1]! - cum[i]!) * (f - i);
  return v >= length ? 0 : v;
}

function plateRect(x: number, y: number, size: number, labelW: number, labelH: number, gap: number, m: number): Rect {
  const half = Math.max(size, labelW) / 2;
  return { x0: x - half - m, x1: x + half + m, y0: y - size / 2 - m, y1: y + size / 2 + gap + labelH + m };
}

/** A moon at (x, y) with its name plate, margin included. */
export function moonRect(plan: OrbitPlan, x: number, y: number): Rect {
  return plateRect(x, y, plan.moon, plan.labelW, plan.labelH, plan.gap, plan.margin);
}

/** The centre game with its name plate, margin included. */
export function centerRect(plan: OrbitPlan): Rect {
  const c = plan.center;
  return plateRect(c.x, c.y, c.size, c.labelW, c.labelH, plan.gap, plan.margin);
}

/** Rects include the margin, so touching counts as overlapping. */
export function overlap(a: Rect, b: Rect): boolean {
  return a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
}

function inBox(r: Rect, w: number, h: number): boolean {
  return r.x0 >= 0 && r.y0 >= 0 && r.x1 <= w && r.y1 <= h;
}

function grow(r: Rect, d: number): Rect {
  return { x0: r.x0 - d, x1: r.x1 + d, y0: r.y0 - d, y1: r.y1 + d };
}

/**
 * K moons evenly spaced by arc length stay clear of each other and of the centre at every phase,
 * continuous rotation included. Phases are sampled at most STEP px of arc apart; any real phase is
 * within half a step of a sample and a moon moves at most that far (chord ≤ arc), so each moon rect
 * is grown by half a step for the overlap checks. The box needs no slack: every point of the sampled ellipse
 * lies within its extents, which already keep the rects inside.
 */
function fits(plan: OrbitPlan, k: number): boolean {
  const spacing = plan.length / k;
  const phases = Math.max(MIN_PHASES, Math.ceil(spacing / STEP));
  const slack = spacing / phases / 2;
  const c = centerRect(plan);
  const rects: Rect[] = new Array(k);
  for (let p = 0; p < phases; p++) {
    for (let j = 0; j < k; j++) {
      const [x, y] = pointAt(plan, (j + p / phases) * spacing);
      const r = moonRect(plan, x, y);
      if (!inBox(r, plan.w, plan.h)) return false;
      const g = grow(r, slack);
      if (overlap(g, c)) return false;
      for (let i = 0; i < j; i++) if (overlap(rects[i]!, g)) return false;
      rects[j] = g;
    }
  }
  return true;
}

function layout(w: number, h: number, moon: number): OrbitPlan {
  const vertical = h > w;
  const labelH = Math.round(moon * 0.3);
  const labelW = Math.round(moon * 2.6);
  const gap = Math.max(4, Math.round(moon * 0.06));
  const margin = Math.max(6, Math.round(moon * 0.08));
  const cLabelH = Math.round(labelH * 1.25);
  const cLabelW = Math.min(Math.round(labelW * 1.25), w - 2 * margin);
  // Moon rect extents around the moon's centre point.
  const halfW = Math.max(moon, labelW) / 2 + margin;
  const above = moon / 2 + margin;
  const below = moon / 2 + gap + labelH + margin;
  const cExtra = gap + cLabelH + 2 * margin; // centre rect height beyond its disc

  let center: OrbitPlan["center"];
  let ellipse: OrbitPlan["ellipse"];
  const rx = w / 2 - halfW;
  if (vertical) {
    // Centre at the top, the ellipse in the area below it.
    const size = Math.max(0, Math.min(2 * moon, Math.floor(h * 0.25 - cExtra)));
    center = { x: w / 2, y: margin + size / 2, size, labelW: cLabelW, labelH: cLabelH };
    const top = size + cExtra + 1; // first free row under the centre rect
    const ry = (h - top - above - below) / 2;
    ellipse = { cx: w / 2, cy: top + above + ry, rx, ry };
  } else {
    // Centre inside the ellipse, between the top and bottom moons.
    const ry = (h - above - below) / 2;
    const cy = above + ry;
    // Moons whose rect can reach above or below the centre sit within dx of the middle;
    // the ellipse there is lower (top) / higher (bottom) than at its very top / bottom.
    const dx = Math.max(2 * moon, cLabelW) / 2 + margin + halfW;
    const dy = dx >= rx ? 0 : ry * Math.sqrt(1 - (dx / rx) ** 2);
    const free0 = cy - dy + below + 1; // under the top moons' plates
    const free1 = cy + dy - above - 1; // above the bottom moons
    const size = Math.max(0, Math.min(2 * moon, Math.floor(free1 - free0 - cExtra)));
    const mid = (free0 + free1) / 2;
    center = { x: w / 2, y: mid - (gap + cLabelH) / 2, size, labelW: cLabelW, labelH: cLabelH };
    ellipse = { cx: w / 2, cy, rx, ry };
  }

  const plan: OrbitPlan = {
    w,
    h,
    vertical,
    moon,
    labelW,
    labelH,
    gap,
    margin,
    center,
    ellipse,
    length: 0,
    slots: 0,
    fallback: false,
  };
  if (ellipse.rx <= 0 || ellipse.ry <= 0 || center.size < moon || cLabelW <= 0) return plan;
  plan.length = tableOf(plan).length;
  if (!inBox(centerRect(plan), w, h)) return plan;
  // Every count up to `slots` must fit: rings use fewer moons than slots, the conveyor exactly slots.
  let k = 0;
  while (k < MAX_SLOTS && fits(plan, k + 1)) k++;
  plan.slots = k;
  return plan;
}

export function planOrbit(width: number, height: number): OrbitPlan {
  // A box not measured yet (NaN, Infinity, negative) gives an empty box, hence a fallback plan.
  const w = Number.isFinite(width) && width > 0 ? width : 0;
  const h = Number.isFinite(height) && height > 0 ? height : 0;
  let moon = Math.min(120, Math.max(MIN_MOON, Math.round(Math.min(w, h) * 0.14)));
  for (;;) {
    const plan = layout(w, h, moon);
    if (plan.slots >= 3) return plan;
    if (moon <= MIN_MOON) {
      plan.fallback = true;
      return plan;
    }
    moon = Math.max(MIN_MOON, moon - 8);
  }
}

/**
 * Places `count` moons (games other than the centre), `offset` in places (float).
 * Up to `slots - 1` games: a closed ring, evenly spread. More: a conveyor of `slots` places
 * looping over the library, fading at the gate (u = 0, the bottom).
 */
export function placeMoons(plan: OrbitPlan, count: number, offset: number): PlacedMoon[] {
  const n = Math.floor(count);
  if (n <= 0 || plan.slots <= 0 || !(plan.length > 0) || !Number.isFinite(offset)) return [];
  const length = plan.length;
  const out: PlacedMoon[] = [];
  if (n <= plan.slots - 1) {
    const spacing = length / n;
    for (let i = 0; i < n; i++) {
      let u = ((i - offset) * spacing) % length;
      if (u < 0) u += length;
      const [x, y] = pointAt(plan, u);
      out.push({ index: i, u, x, y, opacity: 1 });
    }
    return out;
  }
  const spacing = length / plan.slots;
  const first = Math.ceil(offset);
  for (let k = first; k < first + plan.slots; k++) {
    const u = (k - offset) * spacing;
    const [x, y] = pointAt(plan, u);
    const opacity = Math.min(1, Math.max(0, Math.min(u, length - u) / (spacing / 2)));
    out.push({ index: ((k % n) + n) % n, u, x, y, opacity });
  }
  return out;
}
