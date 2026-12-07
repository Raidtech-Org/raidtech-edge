/**
 * Loads the Edge side of the modules installed in the hub's modules folder: their stylesheet and view.js
 * (served by the hub's store at /m/store/pkg/<id>/…). The script calls window.RaidtechEdge.register()
 * (see sdk.ts) and the module appears in the dock. A module updated or removed while the page runs
 * reloads the page: a script cannot be unloaded. A cosmetic (skin) is only its stylesheet, swapped in place.
 */
import { h } from "preact";
import { useEffect, useState } from "preact/hooks";
import { STORE_ID, STYLE_SLOTS, type LocalText, type PackageInfo, type StoreState } from "@raidtech/protocol";
import { HUB_HTTP, hub } from "./hub.ts";
import { tr } from "./i18n.ts";
import { GridIcon } from "./icons.tsx";
import { registerModule, unregisterModule } from "./modules/registry.ts";
import { storeUpdates } from "./storeUpdates.ts";
import type { ModuleRegistration } from "./modules/types.ts";

/** "Températures" in French when the module gives it, else the English name. */
export const localText = (t: LocalText | undefined) => (t === undefined ? "" : typeof t === "string" ? t : tr(t.en, t.fr || t.en));

let packages: PackageInfo[] = [];
let storeState: StoreState = { packages: [] };
const listeners = new Set<(p: PackageInfo[]) => void>();
const stateListeners = new Set<(s: StoreState) => void>();
/** Id -> revision of the view script loaded in this page. */
const loaded = new Map<string, string>();

const revOf = (p: PackageInfo) => p.rev ?? p.version;
const fileUrl = (p: PackageInfo, file: string) => `${HUB_HTTP}${file}?v=${encodeURIComponent(revOf(p))}`;

/** Called by a module's view.js through window.RaidtechEdge.register(). */
export function registerFromPackage(def: ModuleRegistration) {
  if (!def || typeof def.id !== "string" || typeof def.View !== "function") {
    console.warn("RaidtechEdge.register: needs at least { id, View }");
    return;
  }
  const pkg = packages.find((p) => p.id === def.id);
  const iconUrl = pkg?.icon ? fileUrl(pkg, pkg.icon) : undefined;
  const art = iconUrl ? () => h("img", { class: "pkg-icon", src: iconUrl, alt: "", draggable: false }) : undefined;
  registerModule({
    id: def.id,
    get name() {
      return localText(pkg?.name) || def.id;
    },
    icon: def.icon ?? art ?? GridIcon,
    art,
    hubModule: def.hubModule ?? def.id,
    View: def.View,
    useAlert: def.useAlert,
    useGlance: def.useGlance,
    Island: def.Island,
    useIsland: typeof def.useIsland === "function" ? def.useIsland : undefined,
    color: typeof def.color === "string" ? def.color : undefined,
  });
}

function inject(p: PackageInfo) {
  loaded.set(p.id, revOf(p));
  if (p.style) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = fileUrl(p, p.style);
    css.dataset.pkg = p.id;
    if (p.kind === "cosmetic") {
      // Styles load in slot order (shape, material, effect): when two set the same thing, the later slot wins.
      const rank = STYLE_SLOTS.indexOf(p.slot ?? "material");
      css.dataset.cosmetic = String(rank);
      const after = [...document.head.querySelectorAll<HTMLLinkElement>("link[data-cosmetic]")].find((l) => Number(l.dataset.cosmetic) > rank);
      document.head.insertBefore(css, after ?? null);
    } else document.head.appendChild(css);
  }
  if (p.view && p.kind !== "cosmetic") {
    const script = document.createElement("script");
    script.src = fileUrl(p, p.view);
    script.dataset.pkg = p.id;
    script.onerror = () => console.warn(`module ${p.id}: cannot load ${p.view}`);
    document.body.appendChild(script);
  }
}

function apply(s: StoreState) {
  packages = Array.isArray(s?.packages) ? s.packages : [];
  storeState = { ...s, packages };
  listeners.forEach((fn) => fn(packages));
  stateListeners.forEach((fn) => fn(storeState));
  const usable = packages.filter((p) => (p.view || (p.kind === "cosmetic" && p.style)) && !p.error);
  // A skin is only a stylesheet: swapped or taken away in place, no reload.
  for (const [id, rev] of loaded) {
    const was = document.head.querySelector<HTMLLinkElement>(`link[data-pkg="${CSS.escape(id)}"][data-cosmetic]`);
    if (!was) continue;
    const p = usable.find((x) => x.id === id);
    if (p?.kind === "cosmetic" && revOf(p) === rev) continue;
    was.remove();
    loaded.delete(id);
  }
  // Updated or removed since this page loaded its script: start again from a clean page.
  for (const [id, rev] of loaded) {
    const p = usable.find((x) => x.id === id);
    if (!p || revOf(p) !== rev) {
      unregisterModule(id);
      location.reload();
      return;
    }
  }
  for (const p of usable) if (!loaded.has(p.id)) inject(p);
}

/** Follows the installed modules. Call once, after installSdk(). */
export function startPackages() {
  const sync = () => {
    if (hub.status !== "online" || !hub.hasModule(STORE_ID)) return;
    hub.request<StoreState>(STORE_ID, "list").then(apply, () => {});
  };
  hub.on<StoreState>(STORE_ID, "changed", apply);
  let was = hub.status;
  hub.onStatus(() => {
    if (hub.status === "online" && was !== "online") sync();
    was = hub.status;
  });
  sync();
}

/** The installed modules, as the hub reports them (errors included). */
export function usePackages(): PackageInfo[] {
  const [list, setList] = useState(packages);
  useEffect(() => {
    listeners.add(setList);
    return () => void listeners.delete(setList);
  }, []);
  return list;
}

/** Everything the hub's store reports: installed modules, the catalogue, installs in progress. */
export function useStoreState(): StoreState {
  const [s, set] = useState(storeState);
  useEffect(() => {
    set(storeState);
    stateListeners.add(set);
    return () => void stateListeners.delete(set);
  }, []);
  return s;
}

/** Store module: a red dot on its dock button when the Updates tab lists something (add-ons included). */
export function useStoreAlert(): boolean {
  return storeUpdates(useStoreState().catalog?.modules ?? []).length > 0;
}