// Full grid: how many rows and columns of banners fit the whole library in the space it has. Pure, so it is tested.

/** A Steam header is about 460 x 215. */
export const BANNER_ASPECT = 2.15;
/** No banner shorter than this (a touch target). */
export const MIN_TOUCH = 64;

export type GridLayout =
  /** Everything visible at once: `cols` x `rows` equal cells filling the area. */
  | { kind: "fit"; cols: number; rows: number }
  /** Too many for the area: fixed-size cells, scrolling sideways (lying) or up and down (standing). */
  | { kind: "scroll"; axis: "x" | "y"; rows: number; cols: number; cellW: number; cellH: number };

/**
 * Lying (wider than tall): one or two rows. Standing: as many rows as the height allows. Among the layouts whose
 * cells are at least MIN_TOUCH high (and as wide as a banner of that height), the one whose banners come out
 * biggest wins. None fits: scroll with banners of a comfortable size.
 */
export function gridLayout(n: number, w: number, h: number, gap: number): GridLayout {
  if (n <= 0 || w <= 0 || h <= 0) return { kind: "fit", cols: 1, rows: 1 };
  const standing = h > w;
  const maxRows = standing ? n : Math.min(2, n);
  let best: { cols: number; rows: number; score: number } | null = null;
  for (let rows = 1; rows <= maxRows; rows++) {
    const cols = Math.ceil(n / rows);
    const cellW = (w - (cols - 1) * gap) / cols;
    const cellH = (h - (rows - 1) * gap) / rows;
    if (cellH < MIN_TOUCH || cellW < MIN_TOUCH * BANNER_ASPECT) continue;
    const score = Math.min(cellH, cellW / BANNER_ASPECT);
    if (!best || score > best.score) best = { cols, rows, score };
  }
  if (best) return { kind: "fit", cols: best.cols, rows: best.rows };
  if (!standing) {
    const rows = Math.min(2, n);
    const cellH = Math.max(MIN_TOUCH, (h - (rows - 1) * gap) / rows);
    return { kind: "scroll", axis: "x", rows, cols: 0, cellW: cellH * BANNER_ASPECT, cellH };
  }
  const cols = Math.max(1, Math.floor((w + gap) / (300 + gap)));
  const cellW = (w - (cols - 1) * gap) / cols;
  return { kind: "scroll", axis: "y", rows: 0, cols, cellW, cellH: Math.max(MIN_TOUCH, cellW / BANNER_ASPECT) };
}
