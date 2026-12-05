import type { GameView, Running } from "../types.ts";
import type { ViewMemory } from "../viewlogic.ts";

/**
 * What the shell gives every view. `games` is already in order (lead game first for the views that ask for it);
 * `calm` is "" or " ep-calm"; `memory` is where the view keeps its place (selection, offset, slot, scroll) so Back
 * from a sheet returns to it; `open` shows a game's sheet, `play` launches it (the sheet's path), `busy` while it
 * is pending.
 *
 * Shared motion a view can use (views.css): items with class `ep-in` and style `--i: <index>` arrive with the
 * library's stagger (only on the first display); `ep-press` dips while pressed (kept when calm).
 */
export interface ViewProps {
  games: GameView[];
  running: Running | null;
  calm: string;
  memory: ViewMemory;
  open(id: string): void;
  play(game: GameView): void;
  busy: boolean;
}
