/**
 * How the islands share the top of the screen (Raidtech Edge Hub 0.16.8+): as many as fit, whole; while the row is
 * too wide, the least important one goes compact (its slim view), the smallest first among equals; when all are
 * compact and it is still too wide, the least important one waits in "+N". Shown from the widest to the narrowest,
 * left to right. Pure: no DOM, tested in apps/hub/test.
 *
 * Steady (0.16.9+): given the last result, an island goes back to whole (or out of "+N") only with HOLD px to spare,
 * and two islands only swap places when the right one is wider by more than SWAP px; so a clock or a number that
 * grows by a few pixels does not make the bar switch back and forth.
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

/** Room an island needs on top of its width to come back whole or out of "+N". */
export const HOLD = 16;
/** How much wider the island on the right must be to take the place of the one on its left. */
export const SWAP = 24;

/**
 * `room`: the width the row may take. `dotsWidth(n)`: the width of the "+N" chip for n waiting islands (0 for none).
 * `last`: the previous result, to keep what is on screen steady.
 */
export function fitIslands(items: FitItem[], room: number, dotsWidth: (n: number) => number, last?: FitResult): FitResult {
  const was = new Map<string, FitState>();
  for (const s of last?.shown ?? []) was.set(s.id, s.state);
  for (const id of last?.dots ?? []) was.set(id, "dot");
  // What was smaller asks for a little more to grow back.
  const hold = (i: FitItem) => ({
    ...i,
    full: i.full + (was.get(i.id) === "slim" || was.get(i.id) === "dot" ? HOLD : 0),
    slim: i.slim + (was.get(i.id) === "dot" ? HOLD : 0),
  });
  const sized = items.map(hold);
  const state = new Map<string, FitState>(sized.map((i) => [i.id, "full"]));
  const widthOf = (i: FitItem) => (state.get(i.id) === "slim" ? i.slim : i.full);
  const total = () => {
    const shown = sized.filter((i) => state.get(i.id) !== "dot");
    return shown.reduce((a, i) => a + widthOf(i), 0) + dotsWidth(sized.length - shown.length);
  };
  // Least important first, then the one already that small, then the narrowest (its view at that point).
  const first = (pool: FitItem[], w: (i: FitItem) => number, now: FitState) =>
    [...pool].sort((a, b) => a.rank - b.rank || +(was.get(b.id) === now) - +(was.get(a.id) === now) || w(a) - w(b))[0]!;
  while (total() > room) {
    // Compact one that has a narrower slim view; one whose slim view is no narrower stays as it is.
    const whole = sized.filter((i) => state.get(i.id) === "full" && i.slim < i.full);
    if (whole.length) {
      state.set(first(whole, (i) => i.full, "slim").id, "slim");
      continue;
    }
    const shown = sized.filter((i) => state.get(i.id) !== "dot");
    // The last one shown always stays (a lone island too wide is the screen's business).
    if (shown.length <= 1) break;
    state.set(first(shown, widthOf, "dot").id, "dot");
  }
  // Real widths from here on.
  const real = new Map(items.map((i) => [i.id, state.get(i.id) === "slim" ? i.slim : i.full]));
  const w = (id: string) => real.get(id)!;
  const shownIds = items.filter((i) => state.get(i.id) !== "dot");
  // Widest first; with a last order, start from it (new ones by width) and swap only for a clear difference.
  let order = [...shownIds].sort((a, b) => w(b.id) - w(a.id) || b.rank - a.rank).map((i) => i.id);
  const before = (last?.shown ?? []).map((s) => s.id).filter((id) => real.has(id) && state.get(id) !== "dot");
  if (before.length) {
    order = [...before];
    for (const id of shownIds.map((i) => i.id).filter((id) => !before.includes(id)).sort((a, b) => w(b) - w(a))) {
      const at = order.findIndex((o) => w(o) < w(id));
      order.splice(at < 0 ? order.length : at, 0, id);
    }
    for (let moved = true; moved; ) {
      moved = false;
      for (let k = 0; k + 1 < order.length; k++) {
        if (w(order[k + 1]!) - w(order[k]!) > SWAP) {
          [order[k], order[k + 1]] = [order[k + 1]!, order[k]!];
          moved = true;
        }
      }
    }
  }
  const shown = order.map((id) => ({ id, state: state.get(id) as "full" | "slim" }));
  const dots = items
    .filter((i) => state.get(i.id) === "dot")
    .sort((a, b) => b.rank - a.rank)
    .map((i) => i.id);
  return { shown, dots };
}
