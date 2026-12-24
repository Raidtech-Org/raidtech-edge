// Edge side: the state shared by the view and the island (one subscription, whatever the number of components).
import { useEffect, useReducer } from "preact/hooks";
import { hub, HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { CAPTUWURED_ID, picturePath, type Capture, type CaptuwuredState } from "./types.ts";
import { createNotices, idle, linkLost, notEnlarged, press, recordingNow, refused, settle, type Button, type Presses } from "./viewlogic.ts";

let state: CaptuwuredState | undefined;
let presses: Presses = idle();
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

/** What the island says. */
export const notices = createNotices(emit);
/** A failure no button waited for (a hotkey's): the view tells it, since its own island is not shown over it. */
const strays = new Set<(message: string) => void>();

function set(s: CaptuwuredState) {
  state = s;
  presses = s.link === "open" ? recordingNow(presses, !!s.status?.recording) : linkLost(presses);
  emit();
}

function start() {
  if (started) return;
  started = true;
  const refresh = () => {
    if (hub.status === "online") hub.request<CaptuwuredState>(CAPTUWURED_ID, "state").then(set, () => {});
  };
  hub.on<CaptuwuredState>(CAPTUWURED_ID, "changed", set);
  hub.on<Capture>(CAPTUWURED_ID, "saved", (capture) => {
    presses = settle(presses, { capture }, Date.now()).presses;
    notices.show({ capture });
  });
  hub.on<{ message: string }>(CAPTUWURED_ID, "failed", ({ message }) => {
    const { presses: next, claimed } = settle(presses, { message }, Date.now());
    presses = next;
    if (!claimed) strays.forEach((tell) => tell(message));
    notices.show({ message });
  });
  hub.on(CAPTUWURED_ID, "not-enlarged", () => {
    presses = notEnlarged(presses, Date.now());
    emit();
  });
  hub.onStatus(() => {
    if (hub.status === "online") return refresh();
    state = undefined;
    presses = linkLost(presses);
    emit();
  });
  refresh();
}

function useStore() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    start();
    const cb = () => bump(undefined);
    listeners.add(cb);
    cb();
    return () => void listeners.delete(cb);
  }, []);
}

/** The state (undefined until the hub answers, or while it is offline) and the buttons. */
export function useCaptuwured() {
  useStore();
  return { state, presses };
}

export function useNotice() {
  useStore();
  return notices.current;
}

export function useStrays(tell: (message: string) => void) {
  useEffect(() => {
    strays.add(tell);
    return () => void strays.delete(tell);
  }, [tell]);
}

/** Sends an order; how it ends shows on its button. */
export function order(button: Button, what?: { on?: boolean; factor?: number }) {
  presses = press(presses, button, Date.now(), what);
  emit();
  hub.request(CAPTUWURED_ID, button, what, 20_000).catch((err: Error) => {
    presses = refused(presses, button, err.message, Date.now());
    emit();
  });
}

export const openOnPc = (media: number) => hub.request(CAPTUWURED_ID, "open", { media }, 20_000);

export const pictureUrl = (size: "thumb" | "large", capture: Capture) => `${HUB_HTTP}${state?.pictures ?? ""}${picturePath(size, capture)}`;
