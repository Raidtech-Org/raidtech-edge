import { DISCORD_ID, LAUNCHER_ID, MEDIA_ID, SYSTEM_ID } from "@raidtech/protocol";
import { tr } from "../i18n.ts";
import { DiscordIcon, GridIcon, HomeIcon, MediaIcon, PulseIcon } from "../icons.tsx";
import { DiscordView } from "./discord/DiscordView.tsx";
import { DiscordIsland } from "./discord/island.tsx";
import { useDiscordAlert } from "./discord/store.ts";
import { HomeView } from "./home/HomeView.tsx";
import { LauncherView } from "./launcher/LauncherView.tsx";
import { MediaView } from "./media/MediaView.tsx";
import { SystemView } from "./system/SystemView.tsx";
import type { WidgetModule } from "./types.ts";

/**
 * Every module shown in the dock, in order. To add a module:
 *   1. create src/modules/<name>/<Name>View.tsx
 *   2. add an entry here (and a hub module in apps/hub if it needs the PC).
 */
export const modules: WidgetModule[] = [
  { id: "home", get name() { return tr("Home", "Accueil"); }, icon: HomeIcon, View: HomeView },
  { id: "launcher", get name() { return tr("Apps", "Applications"); }, icon: GridIcon, hubModule: LAUNCHER_ID, View: LauncherView },
  { id: "media", get name() { return tr("Media", "Média"); }, icon: MediaIcon, hubModule: MEDIA_ID, View: MediaView },
  { id: "discord", name: "Discord", icon: DiscordIcon, hubModule: DISCORD_ID, View: DiscordView, useAlert: useDiscordAlert, Island: DiscordIsland },
  { id: "system", get name() { return tr("System", "Système"); }, icon: PulseIcon, hubModule: SYSTEM_ID, View: SystemView },
];
