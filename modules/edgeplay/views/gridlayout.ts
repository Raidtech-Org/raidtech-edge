// Full grid: how many rows and columns of banners fill the space it has with the whole library. Pure, so it is tested.

/** A Steam header is about 460 x 215. */
export const BANNER_ASPECT = 2.15;
/** Cells may stretch from this shape... */
export const MIN_ASPECT = 1.6;
/** ...to this one to fill the space (the art is cropped to cover, so it never distorts). */
export const MAX_ASPECT = 2.8;
/** No banner shorter than this (a touch target). */
export const MIN_TOUCH = 64;
/** Height of a banner when the library scrolls sideways (lying). */
const SCROLL_H = 150;
/** Width of a banner when the library scrolls up and down (standing). */
const SCROLL_W = 300;

export type GridLayout =
  /** Everything visible at once: `cols` x `rows` cells (cellW x cellH), the block centred in the area. */
  | { kind: "fit"; cols: number; rows: number; cellW: number; cellH: number }
  /** Too many for the area: fixed-size cells, scrolling sideways (lying) or up and down (standing). */
  | { kind: "scroll"; axis: "x" | "y"; rows: number; cols: number; cellW: number; cellH: number };

/**
 * Tries every row count; each cell takes its whole slot of the area, as long as its shape stays a landscape banner
 * (MIN_ASPECT..MAX_ASPECT), else the largest such shape inside the slot. The layout with the biggest cells wins, so
 * the tiles grow to use the space. None reaches MIN_TOUCH high: scroll with banners of a comfortable size.
 */
export function gridLayout(n: number, w: number, h: number, gap: number): GridLayout {
  if (n <= 0 || w <= 0 || h <= 0) return { kind: "fit", cols: 1, rows: 1, cellW: 0, cellH: 0 };
  let best: { cols: number; rows: number; cellW: number; cellH: number } | null = null;
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows);
    // Same columns with fewer rows already holds everyone: more rows would leave a row empty.
    if (rows > 1 && Math.ceil(n / (rows - 1)) === cols) continue;
    const slotW = (w - (cols - 1) * gap) / cols;
    const slotH = (h - (rows - 1) * gap) / rows;
    if (slotW <= 0 || slotH <= 0) continue;
    let cellW = slotW;
    let cellH = slotH;
    if (cellW / cellH > MAX_ASPECT) cellW = cellH * MAX_ASPECT;
    else if (cellW / cellH < MIN_ASPECT) cellH = cellW / MIN_ASPECT;
    if (cellH < MIN_TOUCH) continue;
    if (!best || cellW * cellH > best.cellW * best.cellH) best = { cols, rows, cellW, cellH };
  }
  if (best) return { kind: "fit", ...best };
  if (w >= h) {
    const rows = Math.max(1, Math.min(n, Math.floor((h + gap) / (SCROLL_H + gap))));
    const cellH = Math.max(MIN_TOUCH, (h - (rows - 1) * gap) / rows);
    return { kind: "scroll", axis: "x", rows, cols: 0, cellW: cellH * BANNER_ASPECT, cellH };
  }
  const cols = Math.max(1, Math.floor((w + gap) / (SCROLL_W + gap)));
  const cellW = (w - (cols - 1) * gap) / cols;
  return { kind: "scroll", axis: "y", rows: 0, cols, cellW, cellH: Math.max(MIN_TOUCH, cellW / BANNER_ASPECT) };
}
