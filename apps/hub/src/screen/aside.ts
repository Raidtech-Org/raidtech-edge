/**
 * "Step aside": the hub's window on the XENEON EDGE makes room for another program's own window there (an Edge asks,
 * e.g. CockpitSwap for Spooner Systems), and shrinks to a thin strip on the dock's side. A swipe from that strip, or
 * the Edge, brings it back. Only with the hub's own window (not the iCUE widget, which the hub cannot hide).
 */
export type AsideReason = "module" | "swipe" | "screen";

export interface AsideState {
  /** The window is stepped aside. */
  aside: boolean;
  /** The module that asked, while aside. */
  owner?: string;
}

export interface ScreenAside {
  /** True while the hub shows the interface in its own window on the XENEON EDGE. */
  available(): boolean;
  /** Steps aside for `owner` (a module id). False when the hub's window is not there. */
  stepAside(owner: string): boolean;
  /** Back, if `owner` is the one it stepped aside for (any owner when omitted). */
  comeBack(owner?: string): void;
  state(): AsideState;
  /** Called on every change, with what caused it. Returns the unsubscribe function. */
  onChange(fn: (state: AsideState, reason: AsideReason) => void): () => void;
}

/** What the controller drives: the window helper (undefined while there is none). */
export interface AsideTarget {
  setAside(on: boolean): void;
}

export function createScreenAside(log?: { info(msg: string): void }) {
  let target: AsideTarget | undefined;
  let owner: string | undefined;
  const listeners = new Set<(s: AsideState, r: AsideReason) => void>();
  const state = (): AsideState => (owner ? { aside: true, owner } : { aside: false });
  const emit = (reason: AsideReason) => {
    const s = state();
    for (const fn of listeners) {
      try {
        fn(s, reason);
      } catch {
        /* a module's listener never breaks the others */
      }
    }
  };
  const back = (reason: AsideReason) => {
    if (!owner) return;
    log?.info(`window back on the XENEON EDGE (${reason})`);
    owner = undefined;
    target?.setAside(false);
    emit(reason);
  };

  const api: ScreenAside = {
    available: () => !!target,
    stepAside(id) {
      if (!target || typeof id !== "string" || !id) return false;
      if (owner === id) return true;
      owner = id;
      log?.info(`window steps aside for ${id}`);
      target.setAside(true);
      emit("module");
      return true;
    },
    comeBack(id) {
      if (id === undefined || id === owner) back("module");
    },
    state,
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };

  return {
    api,
    /** The window helper started (or restarted: it starts in full) or stopped. */
    attach(t: AsideTarget | undefined) {
      target = t;
      if (owner) {
        if (t) t.setAside(true);
        else back("screen");
      }
    },
    /** The user swiped the strip: the window is back. */
    swiped() {
      back("swipe");
    },
  };
}
