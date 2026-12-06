// Lever de soleil (the "horizon" view): where the big sun, the dock and the small half-suns go. Pure, so it is tested.
//
// Lying: name, facts and Play at the top; the selected game rises as a big half-sun from the horizon line in the
// middle; the games before it wait as small half-suns on the horizon to its left, the ones after it to its right,
// each with its name on the ground under it. Standing: the same top (dock, big sun on the horizon); the games after it
// wait in rows of half-suns below, each row on its own horizon line; the ones before it are reached by swiping back.

/** Touch target on the device: arrows, and the smallest half-sun height. */
export const TOUCH = 64;
/** Height of the name, facts and Play block. */
export const DOCK_H = 140;
/** Height of the name under a small half-sun. */
export const LABEL_H = 34;

export interface SunSlot {
  /** Centre of the half-sun's flat side (on its horizon line), in stage px. */
  x: number;
  y: number;
  /** Inside the stage (one more each way waits invisible to glide in). */
  visible: boolean;
}

export interface SunLayout {
  standing: boolean;
  /** The big sun: centre of its flat side on the main horizon line, and radius. */
  sun: { x: number; y: number; r: number };
  /** Diameter of the small half-suns (their visible height is d / 2). */
  d: number;
  /** Where the arrows' centres go: previous, next. */
  prev: { x: number; y: number };
  next: { x: number; y: number };
  /** Distance a swipe travels per game. */
  spacing: number;
  /** Slot of the game j places after (j > 0) or before (j < 0) the selected one; null when that side has no slots. */
  slot(j: number): SunSlot | null;
  /** Largest |j| that has a slot on each side (one beyond the visible ones). */
  reach: { before: number; after: number };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function sunriseLayout(W: number, H: number, gap: number): SunLayout {
  const standing = H > W;
  if (!standing) {
    const y0 = H - LABEL_H - gap;
    const r = Math.max(24, Math.min(y0 - DOCK_H - gap, W * 0.17));
    const d = 2 * clamp(r * 0.3, TOUCH, 120);
    const step = d + gap;
    const first = r + gap + d / 2;
    // Half-suns between the big sun and the arrows at the far ends.
    const room = W / 2 - TOUCH - gap - r - gap;
    const fit = Math.max(0, Math.floor((room + gap) / step));
    const slot = (j: number): SunSlot | null => {
      if (j === 0) return null;
      const k = Math.abs(j);
      return { x: W / 2 + Math.sign(j) * (first + (k - 1) * step), y: y0, visible: k <= fit };
    };
    return {
      standing,
      sun: { x: W / 2, y: y0, r },
      d,
      prev: { x: TOUCH / 2, y: y0 - TOUCH / 2 },
      next: { x: W - TOUCH / 2, y: y0 - TOUCH / 2 },
      spacing: step,
      slot,
      reach: { before: fit + 1, after: fit + 1 },
    };
  }
  // Standing: arrows beside the big sun on its horizon line, so the sun leaves room for them.
  const r = Math.max(24, Math.min(W / 2 - TOUCH - 2 * gap, (H - DOCK_H) * 0.22));
  const y0 = DOCK_H + gap + r;
  const d = 2 * clamp(W * 0.13, TOUCH, 120);
  const cols = Math.max(1, Math.floor((W - gap) / (d + gap)));
  const rowH = d / 2 + LABEL_H + gap;
  const top = y0 + gap * 2;
  const rows = Math.max(0, Math.floor((H - top) / rowH));
  const fit = rows * cols;
  const slot = (j: number): SunSlot | null => {
    if (j <= 0) return null;
    const i = j - 1;
    const row = Math.floor(i / cols);
    const col = i % cols;
    // Centre the last row on what it holds is not needed: every row is laid out full, left to right.
    const x0 = (W - (cols * d + (cols - 1) * gap)) / 2 + d / 2;
    return { x: x0 + col * (d + gap), y: top + row * rowH + d / 2, visible: i < fit };
  };
  return {
    standing,
    sun: { x: W / 2, y: y0, r },
    d,
    prev: { x: TOUCH / 2 + gap, y: y0 - TOUCH / 2 },
    next: { x: W - TOUCH / 2 - gap, y: y0 - TOUCH / 2 },
    spacing: d + gap,
    slot,
    reach: { before: 0, after: fit + cols },
  };
}
