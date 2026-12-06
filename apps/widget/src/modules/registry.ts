import { useEffect, useReducer } from "preact/hooks";
import { DOCK_SLOTS, LAUNCHER_ID, MEDIA_ID, STORE_ID, SYSTEM_ID, UI_ID, type DockLayout, type UiSettings } from "@raidtech/protocol";
import { hub } from "../hub.ts";
import { tr } from "../i18n.ts";
import { EdgesIcon, GridIcon, HomeIcon, MediaIcon, PulseIcon, StoreIcon } from "../icons.tsx";
import { useStoreAlert } from "../packages.ts";
import { AppsArt, EdgesArt, HomeArt, MediaArt, StoreArt, SystemArt } from "./builtinArt.tsx";
// EdgesView imports this file too: only its function declarations are used at load time (hoisted in the cycle).
import { EdgesView, useEdgesAlert } from "./edges/EdgesView.tsx";
import { HomeView } from "./home/HomeView.tsx";
import { LauncherView } from "./launcher/LauncherView.tsx";
import { MediaView } from "./media/MediaView.tsx";
import { StoreView } from "./store/StoreView.tsx";
import { SystemView } from "./system/SystemView.tsx";
import type { WidgetModule } from "./types.ts";

/** The Edges app: every installed module ("Edge") in one place. */
export const EDGES_ID = "edges";

/**
 * Modules built into the interface, in their default order. The `required` ones are fixed at the top of the dock;
 * the user adds up to DOCK_SLOTS others under them (long press on the dock). Discord and the others are "Edges",
 * installed from the Store: they live in the Edges app. Every module opens from the home screen. To add a built-in one:
 *   1. create src/modules/<name>/<Name>View.tsx
 *   2. add an entry here (and a hub module in apps/hub if it needs the PC).
 * Installed modules (the hub's modules folder) are added at run time by register() (see ../packages.ts).
 */
const builtins: WidgetModule[] = [
  { id: "home", get name() { return tr("Home", "Accueil"); }, icon: HomeIcon, art: HomeArt, View: HomeView, required: true },
  { id: EDGES_ID, name: "Edges", icon: EdgesIcon, art: EdgesArt, View: EdgesView, useAlert: useEdgesAlert, required: true },
  { id: "launcher", get name() { return tr("Apps", "Applications"); }, icon: GridIcon, art: AppsArt, hubModule: LAUNCHER_ID, View: LauncherView, required: true },
  { id: "store", get name() { return tr("Store", "Store"); }, icon: StoreIcon, art: StoreArt, hubModule: STORE_ID, View: StoreView, useAlert: useStoreAlert },
  { id: "media", get name() { return tr("Media", "Média"); }, icon: MediaIcon, art: MediaArt, hubModule: MEDIA_ID, View: MediaView, edge: true },
  { id: "system", get name() { return tr("System", "Système"); }, icon: PulseIcon, art: SystemArt, hubModule: SYSTEM_ID, View: SystemView, edge: true },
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

/** A module installed from the Store (or by hand) that does not replace a built-in one. */
export const isInstalledEdge = (m: WidgetModule) => m.source === "installed" && !builtins.some((b) => b.id === m.id);

/** An "Edge": an installed one, or a built-in one shown with them (Media, System). */
export const isEdge = (m: WidgetModule) => isInstalledEdge(m) || (m.source === "builtin" && !!m.edge);

/** The Edges, in the user's order: all of them are in the Edges app. */
export function edgeModules(layout: DockLayout = dock): WidgetModule[] {
  return orderedModules(layout).filter(isEdge);
}

/** Home, Edges and Apps: always at the top of the dock, in this order; they cannot be moved or removed. */
export const isFixed = (m: WidgetModule) => !!m.required;

/** Ids of the installed Edges that had a dock button before 0.12 (layouts without slots). */
function legacyPinned(layout: DockLayout): string[] {
  return layout.pinned ?? orderedModules(layout).filter((m) => isInstalledEdge(m) && !layout.hidden.includes(m.id)).map((m) => m.id);
}

/**
 * Ids of the apps the user put in the dock under the fixed ones, in order (at most DOCK_SLOTS). An id whose
 * module is not loaded (yet) is kept. Layouts saved before 0.12 keep the first apps they showed.
 */
export function dockSlots(layout: DockLayout = dock): string[] {
  const fixed = (id: string) => builtins.some((b) => b.id === id && b.required);
  if (layout.slots) return [...new Set(layout.slots)].filter((id) => !fixed(id)).slice(0, DOCK_SLOTS);
  const pinned = legacyPinned(layout);
  return orderedModules(layout)
    .filter((m) => !isFixed(m) && (isInstalledEdge(m) ? pinned.includes(m.id) : !layout.hidden.includes(m.id)))
    .map((m) => m.id)
    .slice(0, DOCK_SLOTS);
}

/** The dock: the fixed apps, then the user's (only those loaded). */
export function visibleModules(layout: DockLayout = dock): WidgetModule[] {
  const all = allModules();
  const slots = dockSlots(layout).flatMap((id) => all.find((m) => m.id === id) ?? []);
  return [...all.filter(isFixed), ...slots];
}

/** Every module: all of them open from the home screen. */
export function openableModules(): WidgetModule[] {
  return allModules();
}

/** A dock layout with these apps under the fixed ones. */
export function withSlots(slots: string[]): DockLayout {
  const list = [...new Set(slots)].slice(0, DOCK_SLOTS);
  return { order: list, hidden: [], slots: list };
}

/** The same dock with that app added (at the end) or removed; null when the dock is full. */
export function withPinned(layout: DockLayout, id: string, on: boolean): DockLayout | null {
  const slots = dockSlots(layout).filter((x) => x !== id);
  if (on && slots.length >= DOCK_SLOTS) return null;
  return withSlots(on ? [...slots, id] : slots);
}

export const dockLayout = () => dock;

/** Shows a new layout at once (the hub confirms with a "settings" event). */
export function setDockLayout(next: DockLayout) {
  dock = {
    order: [...next.order],
    hidden: [...next.hidden],
    ...(next.pinned ? { pinned: [...next.pinned] } : {}),
    ...(next.slots ? { slots: [...next.slots] } : {}),
    ...(next.edges ? { edges: [...next.edges] } : {}),
  };
  notify();
}

/** Shows a new layout at once and has the hub save it (shared by every screen). The Edges app's order is kept. */
export function saveDockLayout(layout: DockLayout): Promise<unknown> {
  const next: DockLayout = { ...layout, ...(!layout.edges && dock.edges ? { edges: dock.edges } : {}) };
  setDockLayout(next);
  return hub.request<UiSettings>(UI_ID, "set-settings", { dock: next }, 10_000).catch((e: Error) => {
    hub.request<UiSettings>(UI_ID, "settings").then((s) => s?.dock && setDockLayout(s.dock), () => {});
    throw e;
  });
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

/** Follows the hub's Lite mode: the `lite` class on <html> (styles in lite.css, Edges read it with useLite). Call once. */
export function syncLite() {
  const apply = (s?: UiSettings) => s && document.documentElement.classList.toggle("lite", s.lite === true);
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
  return { visible: visibleModules(), all: allModules(), edges: edgeModules(), openable: openableModules(), pinned: dockSlots(), layout: dock };
}
