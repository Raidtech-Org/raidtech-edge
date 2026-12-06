// Edge side: pure view logic (no Preact, so node can test it).
import type { GameView } from "./types.ts";

/** Moves the lead game (running, else most recently played) to index 0; a new array, the rest keep their order. */
export function leadFirst(list: GameView[], runningId: string | undefined, hiddenTab: boolean): GameView[] {
  if (hiddenTab) return list.slice();
  let lead = runningId ? list.findIndex((g) => g.id === runningId) : -1;
  if (lead < 0) {
    let best = 0;
    list.forEach((g, i) => {
      if (g.lastPlayed && g.lastPlayed > best) {
        best = g.lastPlayed;
        lead = i;
      }
    });
  }
  if (lead <= 0) return list.slice();
  return [list[lead]!, ...list.slice(0, lead), ...list.slice(lead + 1)];
}

export interface ViewMemory {
  selected?: string;
  offset?: number;
  /** Lunes: the games around the centre in their orbit order (a swap only exchanges two of them). */
  ring?: string[];
  slot?: string;
  scroll?: number;
}

let memory: ViewMemory = {};
let memoryKey: string | undefined;

/** What a view remembers while open; a different key (`${view}|${sort}|${tab}`) than last time starts afresh. */
export function memoryFor(key: string): ViewMemory {
  if (key !== memoryKey) {
    memoryKey = key;
    memory = {};
  }
  return memory;
}

/** The remembered game if it is still in the list, else the first. */
export const pickSelected = (list: GameView[], mem: ViewMemory): GameView | undefined =>
  list.find((g) => g.id === mem.selected) ?? list[0];

/** Calm (no motion, no blur) in Lite mode or when the user turned animations off. */
export const calmClass = (lite: boolean, animations: boolean | undefined): "" | " ep-calm" =>
  lite || animations === false ? " ep-calm" : "";

/**
 * How the Cartridges rack lays out its cartridges: the number of lines (rows lying, columns standing), and each
 * cartridge's size across them in px (its height lying, its width standing).
 */
export interface Fit {
  rows: number;
  h: number;
}

/**
 * The biggest cartridges that show all `n` games in a rack `w` long (the way it scrolls) and `h` across, in 1 to
 * `maxRows` lines; never smaller than `maxRows` lines filling `h` (more games than fit at that size scroll).
 * `ratio` is a cartridge's length along the rack over its size across: 9/14 lying (rows), 14/9 standing (columns).
 */
export function fitRack(n: number, w: number, h: number, gap: number, maxRows: number, ratio = 9 / 14): Fit {
  const fill = (rows: number) => (h - (rows - 1) * gap) / rows;
  let best: Fit = { rows: maxRows, h: fill(maxRows) };
  for (let rows = 1; rows <= maxRows; rows++) {
    const cols = Math.ceil(Math.max(1, n) / rows);
    const size = Math.min(fill(rows), (w - (cols - 1) * gap) / cols / ratio);
    if (size > best.h) best = { rows, h: size };
  }
  return { rows: best.rows, h: Math.floor(best.h) };
}
