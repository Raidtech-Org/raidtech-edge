// Edge side of EdgeFin (view.js): Jellyfin on the Xeneon, the library to pick from, a player, and a
// remote for the other apps that play.
import { EdgeFinIcon } from "./glyphs.tsx";
import { useJellyfinIsland } from "./island.tsx";
import { JellyfinView } from "./JellyfinView.tsx";
import { startPlayer } from "./player.ts";
import { useJfGlance } from "./store.ts";

startPlayer();

window.RaidtechEdge!.register({
  id: "jellyfin",
  View: JellyfinView,
  // Hub 0.16+ draws the island from this description (older hubs show none).
  useIsland: useJellyfinIsland,
  useGlance: useJfGlance,
  // One colour for the dock and the home card; the Edges app and the Store show the manifest's icon.svg.
  icon: EdgeFinIcon,
  color: "#2fa4c7",
});
