/**
 * How the islands share the top of the screen (Raidtech Edge Hub 0.16.8+): as many as fit, whole; while the row is
 * too wide, the least important one goes compact (its slim view), the smallest first among equals; when all are
 * compact and it is still too wide, the least important one waits in "+N". Shown from the widest to the narrowest,
 * left to right. Pure: no DOM, tested in apps/hub/test.
 */

export type FitState = "full" | "slim" | "dot";

export interface FitItem {
  id: string;
  /** Higher stays whole longer and is shown longer. */
  rank: number;
  /** Measured widths (px) of its whole and slim views (the same when it has no slim view). */
  full: number;
  slim: number;
}

export interface FitResult {
  /** Shown in this order, left to right, with the view each one uses. */
  shown: { id: string; state: "full" | "slim" }[];
  /** Waiting in "+N", most important first. */
  dots: string[];
}

/**
 * `room`: the width the row may take. `dotsWidth(n)`: the width of the "+N" chip for n waiting islands (0 for none).
 */
export function fitIslands(items: FitItem[], room: number, dotsWidth: (n: number) => number): FitResult {
  const state = new Map<string, FitState>(items.map((i) => [i.id, "full"]));
  const widthOf = (i: FitItem) => (state.get(i.id) === "slim" ? i.slim : i.full);
  const total = () => {
    const shown = items.filter((i) => state.get(i.id) !== "dot");
    return shown.reduce((a, i) => a + widthOf(i), 0) + dotsWidth(items.length - shown.length);
  };
  // Least important first, then the narrowest (its view at that point).
  const first = (pool: FitItem[], w: (i: FitItem) => number) => [...pool].sort((a, b) => a.rank - b.rank || w(a) - w(b))[0]!;
  while (total() > room) {
    // Compact one that has a narrower slim view; one whose slim view is no narrower stays as it is.
    const whole = items.filter((i) => state.get(i.id) === "full" && i.slim < i.full);
    if (whole.length) {
      state.set(first(whole, (i) => i.full).id, "slim");
      continue;
    }
    const shown = items.filter((i) => state.get(i.id) !== "dot");
    // The last one shown always stays (a lone island too wide is the screen's business).
    if (shown.length <= 1) break;
    state.set(first(shown, widthOf).id, "dot");
  }
  const shown = items
    .filter((i) => state.get(i.id) !== "dot")
    .sort((a, b) => widthOf(b) - widthOf(a) || b.rank - a.rank)
    .map((i) => ({ id: i.id, state: state.get(i.id) as "full" | "slim" }));
  const dots = items
    .filter((i) => state.get(i.id) === "dot")
    .sort((a, b) => b.rank - a.rank)
    .map((i) => i.id);
  return { shown, dots };
}
