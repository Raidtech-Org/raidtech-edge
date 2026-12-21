// Edge side of CockpitSwap (view.js): one view, the button that hands the Xeneon over to Spooner Systems.
import { CockpitSwapIcon } from "./CockpitSwapIcon.tsx";
import { CockpitSwapView } from "./CockpitSwapView.tsx";

window.RaidtechEdge!.register({
  id: "cockpitswap",
  View: CockpitSwapView,
  icon: CockpitSwapIcon,
  color: "#2aa7c9",
});
