export const WINDOW_EDGE_ID = "window-edge";

/** A window of the list. `id` is all the Edge sends back; what it stands for stays on the PC. */
export interface WindowItem {
  id: string;
  title: string;
  /** The program's name. */
  app: string;
  /** Path of its icon under the hub's address (no icon: the interface draws a letter). */
  icon?: string;
  minimized?: boolean;
  /** Runs as administrator: Windows does not let the hub move it. */
  elevated?: boolean;
}

/** What the Edge shows (event "state", and the answer of every action but "list"). */
export interface WindowState {
  /** The hub shows the interface in its own window on the Xeneon (the only case it can make room). */
  available: boolean;
  /** Windows dragged onto the Xeneon with the mouse fill it. */
  drop: boolean;
  /** The window on the Xeneon; under the hub's window when `showing` is false (after a swipe). */
  window?: WindowItem & { filled: boolean; width: number; height: number };
  showing: boolean;
}
