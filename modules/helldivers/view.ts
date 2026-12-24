// Edge side of DiverLink (view.js): the Galactic War of Helldivers 2, its Major Order, its fronts and its dispatches.
import { DiverView } from "./DiverView.tsx";
import { DiverLinkIcon } from "./glyphs.tsx";
import { useDiverIsland } from "./island.tsx";
import { useWarAlert, useWarGlance } from "./store.ts";

window.RaidtechEdge!.register({
  id: "helldivers",
  View: DiverView,
  // Hub 0.16+ draws the island from this description (older hubs show no island for DiverLink).
  useIsland: useDiverIsland,
  useAlert: useWarAlert,
  useGlance: useWarGlance,
  // One color for the dock and the home card; the Edges app and the Store show the manifest's icon.svg.
  icon: DiverLinkIcon,
  color: "#8a9a2e",
});
