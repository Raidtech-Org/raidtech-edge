// Edge side of the Discord module, built as an installable module: the same code as the built-in one,
// whose imports of the interface's shared files are mapped onto window.RaidtechEdge by ../build.mjs.
import { DiscordIcon } from "../../apps/widget/src/icons.tsx";
import { DiscordView } from "../../apps/widget/src/modules/discord/DiscordView.tsx";
import { DiscordIsland } from "../../apps/widget/src/modules/discord/island.tsx";
import { useDiscordAlert, useDiscordGlance } from "../../apps/widget/src/modules/discord/store.ts";

window.RaidtechEdge!.register({
  id: "discord",
  View: DiscordView,
  Island: DiscordIsland,
  useAlert: useDiscordAlert,
  useGlance: useDiscordGlance,
  icon: DiscordIcon,
  color: "#5865f2",
});
