import { useEffect, useReducer } from "preact/hooks";
import { DISCORD_ID, LAUNCHER_ID, MEDIA_ID, SYSTEM_ID, UI_ID, type DockLayout, type UiSettings } from "@raidtech/protocol";
import { hub } from "../hub.ts";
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
 * Modules built into the interface, in their default dock order. To add one:
 *   1. create src/modules/<name>/<Name>View.tsx
 *   2. add an entry here (and a hub module in apps/hub if it needs the PC).
 * Installed modules (the hub's modules folder) are added at run time by register() (see ../packages.ts).
 */
const builtins: WidgetModule[] = [
  { id: "home", get name() { return tr("Home", "Accueil"); }, icon: HomeIcon, View: HomeView, required: true },
  { id: "launcher", get name() { return tr("Apps", "Applications"); }, icon: GridIcon, hubModule: LAUNCHER_ID, View: LauncherView },
  { id: "media", get name() { return tr("Media", "Média"); }, icon: MediaIcon, hubModule: MEDIA_ID, View: MediaView },
  { id: "discord", name: "Discord", icon: DiscordIcon, hubModule: DISCORD_ID, View: DiscordView, useAlert: useDiscordAlert, Island: DiscordIsland },
  { id: "system", get name() { return tr("System", "Système"); }, icon: PulseIcon, hubModule: SYSTEM_ID, View: SystemView },
].map((m) => Object.assign(withName(m), { source: "builtin" as const }));

/** Spreading a module would freeze its translated name: keep the getter. */
function withName(m: WidgetModule): WidgetModule {
  const desc = Object.getOwnPropertyDescriptor(m, "name");
  const copy = { ...m };
  if (desc?.get) Object.defineProperty(copy, "name", { get: desc.get, enumerable: true });
  return copy;
}

const installed = new Map<string, WidgetModule>();
let dock: DockLayout = { order: [], hidden: [] };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/** Adds or replaces an installed module; one with a built-in id takes the built-in's place. */
export function registerModule(m: WidgetModule) {
  installed.set(m.id, Object.assign(withName(m), { source: "installed" as const }));
  notify();
}

export function unregisterModule(id: string) {
  if (installed.delete(id)) notify();
}

/** Every module, built-in then installed, before the user's order and choices. */
export function allModules(): WidgetModule[] {
  const list = builtins.map((b) => installed.get(b.id) ?? b);
  for (const m of installed.values()) if (!builtins.some((b) => b.id === m.id)) list.push(m);
  return list;
}

/** Every module in the user's order (hidden ones included). */
export function orderedModules(layout: DockLayout = dock): WidgetModule[] {
  const all = allModules();
  const rank = (m: WidgetModule) => {
    const i = layout.order.indexOf(m.id);
    return i < 0 ? layout.order.length + all.indexOf(m) : i;
  };
  return [...all].sort((a, b) => rank(a) - rank(b));
}

/** The modules shown in the dock and on the home screen. */
export function visibleModules(layout: DockLayout = dock): WidgetModule[] {
  return orderedModules(layout).filter((m) => m.required || !layout.hidden.includes(m.id));
}

export const dockLayout = () => dock;

/** Shows a new layout at once (the hub confirms with a "settings" event). */
export function setDockLayout(next: DockLayout) {
  dock = { order: [...next.order], hidden: [...next.hidden] };
  notify();
}

/** Follows the dock layout saved by the hub (shared by every screen). Call once. */
export function syncDockLayout() {
  const apply = (s?: UiSettings) => s?.dock && setDockLayout(s.dock);
  hub.on<UiSettings>(UI_ID, "settings", apply);
  let was = hub.status;
  hub.onStatus(() => {
    if (hub.status === "online" && was !== "online") hub.request<UiSettings>(UI_ID, "settings").then(apply, () => {});
    was = hub.status;
  });
}

/** Re-renders when modules are installed, removed or rearranged. */
export function useModules() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump as () => void);
    return () => void listeners.delete(bump as () => void);
  }, []);
  return { visible: visibleModules(), ordered: orderedModules(), layout: dock };
}
