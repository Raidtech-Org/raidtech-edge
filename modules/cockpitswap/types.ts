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
  /** Its window setting; "window" means it would not open on the Xeneon. */
  mode?: WindowMode;
  /** Our window is stepped aside for it right now. */
  aside: boolean;
  /** Started by a tap, waiting for it to come up. */
  starting: boolean;
}
