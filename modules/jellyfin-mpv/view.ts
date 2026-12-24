// Edge side of the MPV Shim add-on (view.js): a tab in EdgeFin. No island of its own: EdgeFin's shows what plays there.
import { ShimView } from "./ShimView.tsx";

window.RaidtechEdge!.registerAddon({
  id: "jellyfin-mpv",
  parent: "jellyfin",
  tab: { label: () => "MPV Shim" },
  View: ShimView,
});
