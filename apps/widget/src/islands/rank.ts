/**
 * Which islands a screen shows and how much each matters (pure: tested in apps/hub/test/islands-for.test.ts).
 */
import type { IslandSettings } from "@raidtech/protocol";
import type { IslandPriority } from "../modules/types.ts";
import type { IslandEntry } from "./store.ts";

const RANK: Record<IslandPriority, number> = { call: 0, alert: 1, live: 2, info: 3 };

/** Edges whose island matters most after an incoming call (EdgeCord). */
const FIRST = new Set(["discord"]);

/**
 * How much an island matters when the row is short of room (fit.ts): an incoming call; then a notification, for the
 * few seconds it lasts, so it shows whole (EdgeCord's first); then EdgeCord's call; then the rest. A dot tapped comes
 * before all of them.
 */
export function islandRank(e: IslandEntry, front?: string) {
  const told = e.spec.notify || e.spec.priority === "alert";
  const edgecord = FIRST.has(e.module);
  const base = e.spec.priority === "call" ? 6 : told ? (edgecord ? 5.5 : 5) : edgecord ? 4 : 1;
  return base + (e.source === front ? 10 : 0);
}

/**
 * The islands for this screen (Raidtech Edge Hub 0.16.8+): the active view's own island is left out (not its add-ons'
 * notifications, 0.16.14+: a FlareSync pop-up shows inside RaiderFlare too), muted Edges too; while a game runs with
 * "quiet while playing" only calls, alerts and the game's islands stay. A notification takes its Edge's place while it
 * lasts (a message instead of the call, a FlareSync pop-up instead of RaiderFlare's raid). `slot`: where each one is
 * drawn, the same for an Edge whatever it shows, so a notification morphs in place.
 */
export function islandsFor(list: IslandEntry[], s: IslandSettings, active: string) {
  if (!s.enabled) return [];
  const playing = list.some((e) => e.spec.game);
  let kept = list.filter(
    (e) =>
      (e.module !== active || (e.source !== e.module && e.spec.notify)) &&
      !s.muted.includes(e.source) &&
      !(s.quietInGame && playing && !e.spec.game && RANK[e.spec.priority] > RANK.alert),
  );
  const told = new Set(kept.filter((e) => e.spec.notify).map((e) => e.module));
  kept = kept.filter((e) => e.spec.notify || e.spec.priority === "call" || !told.has(e.module));
  kept.sort((a, b) => (RANK[a.spec.priority] ?? 3) - (RANK[b.spec.priority] ?? 3) || a.order - b.order);
  return kept.map((e) => ({ e, slot: kept.filter((x) => x.module === e.module).length > 1 ? e.source : e.module }));
}
