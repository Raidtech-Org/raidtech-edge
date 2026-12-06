// Edge side of the ARC Raiders Edge (view.js): map conditions schedule from MetaForge, favorites and reminders.
import { ArcView } from "./ArcView.tsx";
import { ArcIsland, useArcIsland } from "./island.tsx";
import { RaiderFlareIcon } from "./RaiderFlareIcon.tsx";
import { useArcAlert, useArcGlance } from "./store.ts";

window.RaidtechEdge!.register({
  id: "arc-raiders",
  View: ArcView,
  // Hub 0.16+ draws the island from this description (its add-ons give their own); older hubs use ArcIsland,
  // which also draws the add-ons' islands.
  useIsland: useArcIsland,
  Island: ArcIsland,
  useAlert: useArcAlert,
  useGlance: useArcGlance,
  // One color for the dock and the home card; the Edges app and the Store show the manifest's icon.svg.
  icon: RaiderFlareIcon,
  color: "#1f2c52",
});
