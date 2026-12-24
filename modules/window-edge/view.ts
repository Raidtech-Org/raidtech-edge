// Edge side of Window Edge (view.js): the open windows, a tap sends one full screen to the Xeneon.
import { useWindowGlance } from "./store.ts";
import { WindowEdgeIcon } from "./WindowEdgeIcon.tsx";
import { WindowEdgeView } from "./WindowEdgeView.tsx";

window.RaidtechEdge!.register({
  id: "window-edge",
  View: WindowEdgeView,
  useGlance: useWindowGlance,
  icon: WindowEdgeIcon,
  color: "#b552c4",
});
