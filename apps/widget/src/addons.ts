/**
 * Add-on modules: an installed module whose view.js calls window.RaidtechEdge.registerAddon() instead of register().
 * It gets no dock button: it is a tab inside its parent Edge, which reads them with useAddons(). Shared with modules
 * as `libs.addons` (see sdk.ts, modules/build.mjs) so the parent's view.js uses this same registry.
 */
import { useEffect, useReducer } from "preact/hooks";
import type { AddonRegistration } from "./modules/types.ts";

const addons = new Map<string, AddonRegistration>();
/** Parent id -> add-on id to show when the parent opens (one-shot). */
const requests = new Map<string, string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/** Called by an add-on's view.js through window.RaidtechEdge.registerAddon(). Replaces one with the same id. */
export function registerAddon(def: AddonRegistration): void {
  if (
    !def ||
    typeof def.id !== "string" ||
    typeof def.parent !== "string" ||
    typeof def.tab?.label !== "function" ||
    typeof def.View !== "function"
  ) {
    console.warn("RaidtechEdge.registerAddon: needs at least { id, parent, tab: { label }, View }");
    return;
  }
  addons.set(def.id, {
    id: def.id,
    parent: def.parent,
    tab: { label: def.tab.label },
    View: def.View,
    // Kept with useIsland too: the parent may draw it inside its own view (RaiderFlare's top bar). Over other views,
    // the interface draws the useIsland one (a parent with useIsland does not draw its add-ons' islands).
    Island: typeof def.Island === "function" ? def.Island : undefined,
    useIsland: typeof def.useIsland === "function" ? def.useIsland : undefined,
  });
  notify();
}

/** The add-ons of that Edge, in the order they registered. */
export function addonsOf(parent: string): AddonRegistration[] {
  return [...addons.values()].filter((a) => a.parent === parent);
}

/** The add-ons of that Edge; re-renders when one registers or a tab is requested. */
export function useAddons(parent: string): AddonRegistration[] {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump as () => void);
    return () => void listeners.delete(bump as () => void);
  }, []);
  return addonsOf(parent);
}

/** Every add-on, whatever its parent; re-renders when one registers. */
export function useAllAddons(): AddonRegistration[] {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump as () => void);
    return () => void listeners.delete(bump as () => void);
  }, []);
  return [...addons.values()];
}

/** Asks the parent to show this add-on's tab the next time it mounts or re-renders (e.g. "Open" in the Store). */
export function requestAddonTab(parent: string, addonId: string): void {
  requests.set(parent, addonId);
  notify();
}

/** The add-on tab asked for that parent, if any; reading it clears it. */
export function takeAddonTab(parent: string): string | undefined {
  const id = requests.get(parent);
  requests.delete(parent);
  return id;
}
