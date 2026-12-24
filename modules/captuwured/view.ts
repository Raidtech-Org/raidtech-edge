// Edge side of Captuwured (view.js): the buttons, the latest captures and the island.
import { CaptuwuredView } from "./CaptuwuredView.tsx";
import { CaptuwuredIcon } from "./icons.tsx";
import { useCaptuwuredIsland } from "./island.tsx";

window.RaidtechEdge!.register({
  id: "captuwured",
  View: CaptuwuredView,
  useIsland: useCaptuwuredIsland,
  icon: CaptuwuredIcon,
  color: "#e8818f",
});
