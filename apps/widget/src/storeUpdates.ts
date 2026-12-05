/**
 * What the Store's Updates tab lists, kept free of the DOM so the hub's tests can check it.
 * The Store's red dot (useStoreAlert) uses the same list, so the dot and the tab always agree.
 */
import type { CatalogItem } from "@raidtech/protocol";

/**
 * Every catalogue module with an update, each add-on right after its parent.
 * An add-on whose parent is not in the catalogue is listed on its own.
 */
export function storeUpdates(items: CatalogItem[]): CatalogItem[] {
  const hasParent = (m: CatalogItem) => !!m.addonOf && m.addonOf !== m.id && items.some((x) => x.id === m.addonOf);
  return items
    .filter((m) => !hasParent(m))
    .flatMap((top) => [top, ...items.filter((a) => a.addonOf === top.id && hasParent(a))])
    .filter((m) => m.update);
}

/**
 * What "Update all" starts: only what can install now. An add-on that needs its parent's new version stays
 * (with its reason) until the parent is done; the hub then reports it compatible.
 */
export const updatableNow = (updates: CatalogItem[], busy: (id: string) => boolean) =>
  updates.filter((m) => m.compatible && !busy(m.id));
