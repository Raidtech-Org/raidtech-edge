// Edge side of EdgePlay (view.js): the installed games of every launcher, their sheets, Play, and the session clock.
import { EdgePlayIcon } from "./EdgePlayIcon.tsx";
import { EdgePlayView } from "./EdgePlayView.tsx";
import { EdgePlayIsland } from "./island.tsx";
import { useEdgePlayGlance } from "./store.ts";

window.RaidtechEdge!.register({
  id: "edgeplay",
  View: EdgePlayView,
  Island: EdgePlayIsland,
  useGlance: useEdgePlayGlance,
  // One color for the dock and the home card; the Edges app and the Store show the manifest's icon.svg.
  icon: EdgePlayIcon,
  color: "#b07a12",
});
