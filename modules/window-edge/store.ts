// What the PC side says, shared by the view and the Edge's icon (it stays while another view is on screen).
import { useEffect, useState } from "preact/hooks";
import { useHubStatus } from "../../apps/widget/src/hooks.ts";
import { hub } from "../../apps/widget/src/hub.ts";
import { WINDOW_EDGE_ID, type WindowState } from "./types.ts";

let last: WindowState | undefined;
const listeners = new Set<(s: WindowState) => void>();

export function setWindowState(s: WindowState) {
  last = s;
  for (const fn of listeners) fn(s);
}
hub.on<WindowState>(WINDOW_EDGE_ID, "state", setWindowState);

export function useWindowState(): WindowState | undefined {
  const status = useHubStatus();
  const [state, setState] = useState(last);
  useEffect(() => {
    listeners.add(setState);
    if (last) setState(last);
    return () => void listeners.delete(setState);
  }, []);
  useEffect(() => {
    if (status === "online") hub.request<WindowState>(WINDOW_EDGE_ID, "state").then(setWindowState, () => {});
  }, [status]);
  return state;
}

/** The app waiting under the hub's window, on the Edge's icon. */
export function useWindowGlance() {
  return useWindowState()?.window?.app ?? null;
}
