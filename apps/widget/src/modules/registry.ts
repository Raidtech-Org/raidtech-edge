import { DISCORD_ID, LAUNCHER_ID, SYSTEM_ID } from "@raidtech/protocol";
import { GridIcon, HeadsetIcon, HomeIcon, PulseIcon } from "../icons.tsx";
import { DiscordView } from "./discord/DiscordView.tsx";
import { useDiscordAlert } from "./discord/store.ts";
import { HomeView } from "./home/HomeView.tsx";
import { LauncherView } from "./launcher/LauncherView.tsx";
import { SystemView } from "./system/SystemView.tsx";
import type { WidgetModule } from "./types.ts";

/**
 * Every module shown in the dock, in order. To add a module:
 *   1. create src/modules/<name>/<Name>View.tsx
 *   2. add an entry here (and a hub module in apps/hub if it needs the PC).
 */
export const modules: WidgetModule[] = [
  { id: "home", name: "Accueil", icon: HomeIcon, View: HomeView },
  { id: "launcher", name: "Applications", icon: GridIcon, hubModule: LAUNCHER_ID, View: LauncherView },
  { id: "discord", name: "Discord", icon: HeadsetIcon, hubModule: DISCORD_ID, View: DiscordView, useAlert: useDiscordAlert },
  { id: "system", name: "Système", icon: PulseIcon, hubModule: SYSTEM_ID, View: SystemView },
];
