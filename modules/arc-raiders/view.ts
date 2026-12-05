// Edge side of the ARC Raiders Edge (view.js): map conditions schedule from MetaForge, favorites and reminders.
import { ArcView } from "./ArcView.tsx";
import { ArcIsland } from "./island.tsx";
import { useArcAlert, useArcGlance } from "./store.ts";

window.RaidtechEdge!.register({
  id: "arc-raiders",
  View: ArcView,
  Island: ArcIsland,
  useAlert: useArcAlert,
  useGlance: useArcGlance,
  color: "#1f2c52",
});
