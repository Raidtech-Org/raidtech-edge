// Edge side of the Discord module, built as an installable module: the same code as the built-in one,
// whose imports of the interface's shared files are mapped onto window.RaidtechEdge by ../build.mjs.
import { EdgeCordIcon } from "../../apps/widget/src/modules/discord/EdgeCordIcon.tsx";
import { DiscordView } from "../../apps/widget/src/modules/discord/DiscordView.tsx";
import { DiscordIsland } from "../../apps/widget/src/modules/discord/island.tsx";
import { useDiscordAlert, useDiscordGlance } from "../../apps/widget/src/modules/discord/store.ts";

window.RaidtechEdge!.register({
  id: "discord",
  View: DiscordView,
  Island: DiscordIsland,
  useAlert: useDiscordAlert,
  useGlance: useDiscordGlance,
  // One color for the dock and the home card; the Edges app and the Store show the manifest's icon.svg.
  icon: EdgeCordIcon,
  color: "#3b30a6",
});
