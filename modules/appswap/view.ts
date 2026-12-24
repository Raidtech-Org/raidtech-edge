// Edge side of AppSwap (view.js): the open windows, a tap sends one full screen to the Xeneon.
import { useWindowGlance } from "./store.ts";
import { AppSwapIcon } from "./AppSwapIcon.tsx";
import { AppSwapView } from "./AppSwapView.tsx";

window.RaidtechEdge!.register({
  id: "appswap",
  View: AppSwapView,
  useGlance: useWindowGlance,
  icon: AppSwapIcon,
  color: "#b552c4",
});
