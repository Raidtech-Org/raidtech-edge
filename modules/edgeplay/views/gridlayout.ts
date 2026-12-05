// Full grid: how many rows and columns of banners fit the whole library in the space it has. Pure, so it is tested.

/** A Steam header is about 460 x 215. */
export const BANNER_ASPECT = 2.15;
/** No banner shorter than this (a touch target). */
export const MIN_TOUCH = 64;

export type GridLayout =
  /** Everything visible at once: `cols` x `rows` cells of banner shape (cellW x cellH), the block centred in the area. */
  | { kind: "fit"; cols: number; rows: number; cellW: number; cellH: number }
  /** Too many for the area: fixed-size cells, scrolling sideways (lying) or up and down (standing). */
  | { kind: "scroll"; axis: "x" | "y"; rows: number; cols: number; cellW: number; cellH: number };

/**
 * Lying (wider than tall): one or two rows. Standing: as many rows as the height allows. Among the layouts whose
 * cells are at least MIN_TOUCH high (and as wide as a banner of that height), the one whose banners come out
 * biggest wins. None fits: scroll with banners of a comfortable size.
 */
export function gridLayout(n: number, w: number, h: number, gap: number): GridLayout {
  if (n <= 0 || w <= 0 || h <= 0) return { kind: "fit", cols: 1, rows: 1, cellW: 0, cellH: 0 };
  const standing = h > w;
  const maxRows = standing ? n : Math.min(2, n);
  let best: { cols: number; rows: number; cellW: number; cellH: number } | null = null;
  for (let rows = 1; rows <= maxRows; rows++) {
    const cols = Math.ceil(n / rows);
    // Each cell keeps the banner shape: the biggest one that fits the area's slot for it.
    const slotW = (w - (cols - 1) * gap) / cols;
    const slotH = (h - (rows - 1) * gap) / rows;
    const cellH = Math.min(slotH, slotW / BANNER_ASPECT);
    if (cellH < MIN_TOUCH) continue;
    if (!best || cellH > best.cellH) best = { cols, rows, cellW: cellH * BANNER_ASPECT, cellH };
  }
  if (best) return { kind: "fit", ...best };
  if (!standing) {
    const rows = Math.min(2, n);
    const cellH = Math.max(MIN_TOUCH, (h - (rows - 1) * gap) / rows);
    return { kind: "scroll", axis: "x", rows, cols: 0, cellW: cellH * BANNER_ASPECT, cellH };
  }
  const cols = Math.max(1, Math.floor((w + gap) / (300 + gap)));
  const cellW = (w - (cols - 1) * gap) / cols;
  return { kind: "scroll", axis: "y", rows: 0, cols, cellW, cellH: Math.max(MIN_TOUCH, cellW / BANNER_ASPECT) };
}
