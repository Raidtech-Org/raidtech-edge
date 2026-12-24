export const COCKPITSWAP_ID = "cockpitswap";

export type WindowMode = "edge" | "window" | "auto";

/** What the Edge shows (event "state", and the answer of every action). */
export interface CockpitState {
  /** The hub shows the interface in its own window on the Xeneon (the only case it can step aside). */
  screen: boolean;
  /** Spooner Systems was found on this PC. */
  found: boolean;
  /** Its app folder's name, to show where it was found. */
  folder?: string;
  running: boolean;
  /** Its window setting; "window" means it does not go to the Xeneon by itself. */
  mode?: WindowMode;
  /** The hub can put a floating window there (0.16.34 or newer). */
  canPlace?: boolean;
  /** Its floating window is on the Xeneon now, maybe under ours: it can be put back. */
  placed?: boolean;
  /** Our window is stepped aside for it right now. */
  aside: boolean;
  /** Started by a tap, waiting for it to come up. */
  starting: boolean;
}
