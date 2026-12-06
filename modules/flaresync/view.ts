// Edge side of FlareSync (view.js): a tab inside RaiderFlare, no dock button. Loaded at start whether the tab is shown
// or not, so the end of a match and the pop-ups are caught anywhere on the Edge.
import { FlareSyncView } from "./FlareSyncView.tsx";
import { FlareIsland, useFlareIsland } from "./island.tsx";
import { startFlare } from "./store.ts";

startFlare();

window.RaidtechEdge!.registerAddon({
  id: "flaresync",
  parent: "arc-raiders",
  tab: { label: () => "FlareSync" },
  View: FlareSyncView,
  // Hub 0.16+ draws the island over other views from this description; FlareIsland stays for RaiderFlare's top bar
  // and for older hubs.
  useIsland: useFlareIsland,
  Island: FlareIsland,
});
