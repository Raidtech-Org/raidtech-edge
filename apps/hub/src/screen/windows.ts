/**
 * Another program's window, full screen on the XENEON EDGE: lists the open windows, sends one there (the hub's window
 * steps aside for it, see aside.ts), gives it back exactly where it was, and takes one dropped there with the mouse.
 * One window at a time, whichever Edge asked. The work on the windows is done by the screen helper (WindowPlacer.cs);
 * this side keeps who asked for what, and ties it to the stepping aside.
 *
 * A swipe brings the hub's window back over the placed one, which stays there: `show` returns to it at once,
 * `giveBack` puts it back where it was.
 */
import { tr } from "../i18n.ts";
import { ModuleError } from "../module.ts";
import type { ScreenAside } from "./aside.ts";

/** A window open on the PC. */
export interface OpenWindow {
  /** Names it for `send`; means nothing else. */
  id: string;
  title: string;
  /** The program's name ("Spotify"). */
  app: string;
  pid: number;
  /** Full path of the program. For other code on the PC: never sent to the Edge's view. */
  exe?: string;
  /** Its icon, a PNG in base64. */
  icon?: string;
  minimized?: boolean;
  /** Runs as administrator: Windows does not let the hub move it. */
  elevated?: boolean;
}

export interface PlacedWindow extends OpenWindow {
  /** It covers the whole XENEON EDGE; false when the program keeps a size of its own. */
  filled: boolean;
  width: number;
  height: number;
}

/** Why the placed window changed. "gone" ones: it left by itself and has its frame and place back. */
export type WindowsReason = "sent" | "dropped" | "back" | "closed" | "minimized" | "hidden" | "moved" | "screen" | "drop-failed";

export interface WindowsState {
  /** The module it was sent for. */
  owner?: string;
  /** The window on the XENEON EDGE (under the hub's window after a swipe). */
  window?: PlacedWindow;
}

export interface ScreenWindows {
  /** True while the hub shows the interface in its own window on the XENEON EDGE. */
  available(): boolean;
  /** The open windows, the most recently used first. */
  list(): Promise<OpenWindow[]>;
  /** Puts a window full screen on the XENEON EDGE and steps the hub's window aside. The one already there goes back first. */
  send(owner: string, id: string): Promise<PlacedWindow>;
  /** Steps aside again for the window still there (after a swipe). False when there is none of this owner. */
  show(owner: string): boolean;
  /** Puts the window back where it was; the hub's window comes back. Does nothing when it is not this owner's. */
  giveBack(owner: string): Promise<void>;
  /** Takes the windows dragged onto the XENEON EDGE with the mouse, for this owner; false stops. */
  setDrop(owner: string, on: boolean): void;
  state(): WindowsState;
  /** Called on every change, with what caused it (and the message to show for "drop-failed"). Returns the unsubscribe function. */
  onChange(fn: (state: WindowsState, reason: WindowsReason, error?: string) => void): () => void;
}

export type WindowOp = "list" | "place" | "back" | "drop" | "say";

/** What the controller drives: the window helper (undefined while there is none). */
export interface WindowsTarget {
  /** Rejects with an Error whose message is the helper's code ("elevated", "hung"…). */
  windowOp(op: WindowOp, arg?: { window?: string; text?: string }): Promise<unknown>;
}

/** The helper's error codes, in words. */
export function windowError(code: string): string {
  switch (code) {
    case "elevated":
      return tr(
        "This app runs as administrator: Windows does not let the hub move its window.",
        "Cette app tourne en administrateur : Windows ne laisse pas le hub déplacer sa fenêtre.",
      );
    case "hung":
      return tr("This app is not responding right now.", "Cette app ne répond pas pour le moment.");
    case "gone":
      return tr("This window is no longer open.", "Cette fenêtre n'est plus ouverte.");
    case "refused":
      return tr("This app refuses to move its window.", "Cette app refuse de déplacer sa fenêtre.");
    case "screen":
      return tr(
        "Only with the hub's own window on the Xeneon (tray menu: Show on the XENEON EDGE), not in iCUE.",
        "Seulement avec la fenêtre du hub sur le Xeneon (menu de l'icône : Afficher sur le XENEON EDGE), pas dans iCUE.",
      );
    default:
      return tr("The window could not be moved.", "La fenêtre n'a pas pu être déplacée.");
  }
}

export function createScreenWindows(aside: ScreenAside, log?: { info(msg: string): void }) {
  let target: WindowsTarget | undefined;
  let owner: string | undefined;
  let placed: PlacedWindow | undefined;
  let dropOwner: string | undefined;
  /** Moves one window at a time: two quick taps run one after the other. */
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(s: WindowsState, r: WindowsReason, e?: string) => void>();

  const state = (): WindowsState => (placed ? { owner, window: placed } : {});
  const emit = (reason: WindowsReason, error?: string) => {
    const s = state();
    for (const fn of listeners) {
      try {
        fn(s, reason, error);
      } catch {
        /* a module's listener never breaks the others */
      }
    }
  };
  const op = async (name: WindowOp, arg?: { window?: string; text?: string }) => {
    if (!target) throw new ModuleError(windowError("screen"));
    try {
      return await target.windowOp(name, arg);
    } catch (err) {
      throw new ModuleError(windowError((err as Error).message));
    }
  };
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };
  const arrived = (who: string, w: PlacedWindow, reason: "sent" | "dropped") => {
    owner = who;
    placed = w;
    log?.info(`"${w.app}" on the XENEON EDGE for ${who} (${reason})`);
    aside.stepAside(who);
    emit(reason);
  };
  /** It is no longer there: the hub's window comes back if it had stepped aside for it. */
  const left = (reason: WindowsReason) => {
    if (!placed) return;
    const who = owner;
    log?.info(`"${placed.app}" left the XENEON EDGE (${reason})`);
    placed = owner = undefined;
    aside.comeBack(who);
    emit(reason);
  };
  const sendDrop = () => {
    const words = dropOwner ? tr("Drop here to fill the Xeneon", "Dépose ici pour remplir le Xeneon") : "";
    void target?.windowOp("drop", { text: words }).catch(() => {});
  };

  // Another Edge takes the screen (CockpitSwap): the window placed for the first one goes back.
  aside.onChange((s) => {
    if (s.aside && placed && s.owner !== owner) {
      void serial(async () => {
        if (!placed || aside.state().owner === owner) return;
        await op("back");
        placed = owner = undefined;
        emit("back");
      }).catch(() => {});
    }
  });

  const api: ScreenWindows = {
    available: () => !!target,
    async list() {
      return ((await op("list")) as OpenWindow[] | null) ?? [];
    },
    send: (who, id) =>
      serial(async () => {
        if (typeof id !== "string" || !/^-?\d{1,19}$/.test(id)) throw new ModuleError(windowError("gone"));
        const w = (await op("place", { window: id })) as PlacedWindow;
        arrived(who, w, "sent");
        return w;
      }),
    show(who) {
      if (!placed || owner !== who) return false;
      return aside.stepAside(who);
    },
    giveBack: (who) =>
      serial(async () => {
        if (!placed || owner !== who) return;
        await op("back");
        left("back");
      }),
    setDrop(who, on) {
      if (on) dropOwner = who;
      else if (dropOwner === who) dropOwner = undefined;
      else return;
      sendDrop();
    },
    state,
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };

  return {
    api,
    /** The window helper started, or stopped (it gives the window back before it goes). */
    attach(t: WindowsTarget | undefined) {
      left("screen");
      target = t;
      if (dropOwner) sendDrop();
    },
    /** The helper crashed and starts again: it gives the window back by itself, and knows nothing of the drops. */
    restarted() {
      left("screen");
      if (dropOwner) sendDrop();
    },
    /** The drop zone's words follow the language. */
    relabel() {
      if (dropOwner) sendDrop();
    },
    /** What the helper says without being asked. */
    event(e: { event?: string; reason?: string; window?: PlacedWindow; error?: string; title?: string }) {
      switch (e.event) {
        case "gone":
          left((e.reason as WindowsReason) ?? "closed");
          break;
        case "wanted": // its taskbar button, Alt+Tab
          if (owner) aside.stepAside(owner);
          break;
        case "dropped":
          if (!e.window) break;
          if (dropOwner) arrived(dropOwner, e.window, "dropped");
          else void op("back").catch(() => {}); // turned off meanwhile
          break;
        case "drop-failed": {
          const why = windowError(e.error ?? "");
          void target?.windowOp("say", { text: why }).catch(() => {}); // on the Xeneon, whatever view is there
          emit("drop-failed", why);
          break;
        }
      }
    },
  };
}
