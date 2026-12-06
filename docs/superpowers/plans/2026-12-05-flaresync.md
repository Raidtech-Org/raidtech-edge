# FlareSync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add-on modules (a Store module that adds a tab to another Edge), and FlareSync, an add-on that shows the user's ArcTracker account as a "FlareSync" tab in RaiderFlare.

**Architecture:** The manifest gains `addonOf` / `addonOfMin`; the hub's store checks the parent, the Edge SDK gains `registerAddon`, and RaiderFlare draws one tab per add-on inside its own frame (top bar, hints bar) and hosts the add-on's island. FlareSync's hub side reads ArcTracker's API with the user's two keys, computes needed items / verdicts / pop-up events, caches public data and item images; its Edge side renders five pages in ArcTracker's look.

**Tech Stack:** TypeScript, Node 24 (`node:test`), Preact, esbuild via `modules/build.mjs`, pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-05-raiderflare-arctracker-addon-design.md` (approved). Read it before any task.

## Global Constraints

- Names: Store/tab name **"FlareSync"** in both languages, module id **`flaresync`**, never "ArcTracker" in our names; credit line "Data: ArcTracker · unofficial add-on, not affiliated with ArcTracker or Embark Studios" / "Données : ArcTracker · module non officiel, sans lien avec ArcTracker ni Embark Studios".
- User-facing app names: "Raidtech Edge Hub", "Raidtech Edge", screen "Xeneon", modules "Edges".
- No ArcTracker key in the repo, the exe or any fixture. Keys live only in `%APPDATA%\RaidtechEdge\modules-data\flaresync\keys.json` and never reach the Edge.
- API base `https://arctracker.io`; user endpoints send `X-App-Key` and `Authorization: Bearer …`; budget: ≤ ~50 requests/hour (limit is 500/h per app).
- The Edge never calls a third-party host: item images go through the hub (`/m/flaresync/img/<itemId>`).
- `MODULE_SDK` stays `1`. New hub version = next minor after the current `apps/hub/src/version.ts` at release time (0.14.0 if nothing else shipped). RaiderFlare 1.6.3 → **1.7.0**, its `minHub` = that hub version. FlareSync 1.0.0: `minHub` = that hub version, `addonOf: "arc-raiders"`, `addonOfMin: "1.7.0"`.
- All UI text through `tr(en, fr)`; item names from the API's `name.fr` / `name.en`.
- Shared checkout: other sessions edit this folder; check `git status` before committing, commit only your files. Release builds from a clean worktree. Install test builds only with `RAIDTECH_EDGE_HOME` set in the same command.
- Release notes in English.

## Review Focus

1. **Bad `keys.json`** (empty, spaces or quotes around a key, keys swapped, wrong prefix, invalid JSON): the setup page names the exact problem ("the app key must start with arc_k1_"), never a raw stack or "HTTP 401" alone. → tests in Task 6.
2. **ArcTracker unreachable or 5xx while the hub starts**: the last good state is loaded from disk and shown with "Not updated: <reason>"; nothing goes blank. → test in Task 6.
3. **An item id in the user's data that `/api/items` does not know** (new game patch): shown under its id with no image, left out of verdict totals, no crash. → test in Task 5.
4. **429 or `X-RateLimit-Remaining: 0`**: no request until `X-RateLimit-Reset`; the Refresh button says when it can run again. → test in Task 6.
5. **Endpoints that answer 404 "no data"** (account never synced, no rounds yet): an empty section with a sentence ("No raid synced yet"), not an error banner. → test in Task 6.

---

### Task 1: Manifest fields `addonOf` / `addonOfMin`

**Files:**
- Modify: `packages/protocol/src/index.ts` (`ModuleManifest`, `PackageInfo`, `CatalogItem`)
- Modify: `apps/hub/src/modules/store/index.ts:104-141` (`parseManifest`)
- Test: `apps/hub/test/store.test.ts`

**Interfaces:**
- Produces: `ModuleManifest.addonOf?: string`, `ModuleManifest.addonOfMin?: string`; `PackageInfo.addonOf?: string`; `CatalogItem.addonOf?: string`.

- [ ] **Step 1: Add to the "manifest checks" test**

```ts
assert.equal(parseManifest(manifest({ addonOf: "arc-raiders", addonOfMin: "1.7.0" }), "0.10.0").addonOf, "arc-raiders");
assert.equal(parseManifest(manifest({ addonOf: "arc-raiders" }), "0.10.0").addonOfMin, undefined);
assert.throws(() => parseManifest(manifest({ addonOf: "Bad Id" }), "0.10.0"), /addonOf/);
assert.throws(() => parseManifest(manifest({ addonOf: "hello" }), "0.10.0"), /addonOf/); // its own id
assert.throws(() => parseManifest(manifest({ addonOfMin: "1.0.0" }), "0.10.0"), /addonOfMin/); // without addonOf
assert.throws(() => parseManifest(manifest({ addonOf: "x", addonOfMin: "v1" }), "0.10.0"), /addonOfMin/);
```

- [ ] **Step 2:** `pnpm --filter @raidtech/edge-hub test` → the new assertions fail.
- [ ] **Step 3:** Add the three optional fields to the protocol types (doc comments: "Id of the Edge this add-on plugs into: no dock button, a tab in that Edge" / "Oldest version of that Edge it needs"). In `parseManifest`, validate `addonOf` with `ID_RE` and ≠ `m.id`, `addonOfMin` like `version` and only with `addonOf`; return both.
- [ ] **Step 4:** Tests pass; `pnpm typecheck` passes.
- [ ] **Step 5:** Commit `Store: addonOf / addonOfMin in module manifests`.

### Task 2: Store rules for add-ons (hub)

**Files:**
- Modify: `apps/hub/src/modules/store/index.ts` (`catalogItem`, `install`, `uninstall`, package info built in `load`)
- Test: `apps/hub/test/store.test.ts`

**Interfaces:**
- Consumes: Task 1 fields.
- Produces: `CatalogItem.addonOf` filled from the manifest; `CatalogItem.compatible = false` with `reason` "Requires <parent name>" / "Update <parent name> to <addonOfMin>" (`tr`: "Demande <nom>" / "Mets à jour <nom> en <version>") when the parent is not installed or older; `PackageInfo.addonOf`; `install` throws `ModuleError` with the same reason; `uninstall(parentId)` also uninstalls every installed module whose manifest has `addonOf === parentId`.

- [ ] **Step 1: Tests**, using the file's existing catalogue fixtures and `writeModule` helper:
  - `"an add-on needs its parent"`: catalogue has `parent` 1.0.0 and `addon` (`addonOf: "parent"`, `addonOfMin: "1.1.0"`); nothing installed → `addon` item `compatible === false`, `reason` matches `/parent/i`; install of `addon` rejects. Install `parent` 1.0.0 → reason matches `/1\.1\.0/`. Parent 1.1.0 installed → `compatible === true`, install succeeds, `packages` entry has `addonOf === "parent"`.
  - `"uninstalling the parent removes its add-ons"`: both installed, `uninstall` parent → neither in `packages`; `modules-data\addon` still exists.
- [ ] **Step 2:** Run, see them fail.
- [ ] **Step 3:** Implement: in `catalogItem`, after `compat(e)`, a parent check that reads `loaded.get(addonOf)` and its manifest version (use `isNewer`); `install` runs the same check before downloading; `uninstall` loops over add-ons first (same job/rescan path); copy `addonOf` into `PackageInfo`.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Commit `Store: add-ons need their parent and leave with it`.

### Task 3: Edge SDK `registerAddon`, add-on registry, Store and Edges screens

**Files:**
- Create: `apps/widget/src/addons.ts`
- Modify: `apps/widget/src/modules/types.ts` (add `AddonRegistration`, `AddonViewProps`)
- Modify: `apps/widget/src/sdk.ts` (`registerAddon`, `libs.addons`)
- Modify: `modules/build.mjs` (`VIEW_SHARED` maps `apps/widget/src/addons.ts` → `"addons"`)
- Modify: `apps/widget/src/modules/store/StoreView.tsx`, `apps/widget/src/modules/edges/EdgesView.tsx`

**Interfaces:**
- Produces (in `types.ts`):

```ts
export interface AddonFrameProps { hints?: AddonHint[]; right?: ComponentChildren; children: ComponentChildren }
export interface AddonHint { icon: ComponentChildren; label: string; on?: boolean; disabled?: boolean; onPress(): void }
/** What the parent gives its add-on's page. */
export interface AddonViewProps { Frame: ComponentType<AddonFrameProps>; inRaid?: boolean }
export interface AddonRegistration {
  id: string;            // the add-on's module id (its hub module)
  parent: string;        // id of the Edge it plugs into
  tab: { label: () => string };
  View: ComponentType<AddonViewProps>;
  /** Pill shown by the parent's island when the parent has nothing live; onOpen opens the parent on this tab. */
  Island?: ComponentType<{ onOpen(): void }>;
}
```

- Produces (in `addons.ts`): `registerAddon(def: AddonRegistration): void`, `useAddons(parent: string): AddonRegistration[]` (re-renders on change), `requestAddonTab(parent: string, addonId: string): void` and `takeAddonTab(parent: string): string | undefined` (one-shot request read by the parent when it mounts or re-renders).
- `window.RaidtechEdge.registerAddon` = `registerAddon`; `libs.addons` exposes the module so a parent's view.js (RaiderFlare) uses the same registry.

- [ ] **Step 1:** Implement `addons.ts` (a Map by id + listener set, same pattern as `modules/registry.ts`); validate `{ id, parent, tab.label, View }` like `registerFromPackage` does, warn and ignore otherwise.
- [ ] **Step 2:** Store screen: catalogue items with `addonOf` are left out of the Discover / Updates grids and the Installed list's top level; the parent's `Sheet` gets a section "Add-ons" / "Modules complémentaires" listing them with their own Install / Update / Uninstall button and their `reason` when not compatible. Edges screen: filter `addonOf` items out of its catalogue list (line ~402).
- [ ] **Step 3:** `pnpm typecheck` and `pnpm build` pass; `pnpm modules:build` still builds `discord` and `arc-raiders`.
- [ ] **Step 4:** Check in the preview (dev widget against a dev hub with `RAIDTECH_EDGE_HOME` set to a temp folder and a local catalogue containing a dummy add-on): the add-on is not in Discover, is on the parent's sheet, greyed with its reason until the parent is installed. Screenshot.
- [ ] **Step 5:** Commit `Edge: add-on registry, registerAddon, add-ons on their parent's Store sheet`.

### Task 4: RaiderFlare hosts add-on tabs (1.7.0)

**Files:**
- Modify: `modules/arc-raiders/ArcView.tsx`, `modules/arc-raiders/island.tsx`, `modules/arc-raiders/module.json` (version 1.7.0, `minHub`), `modules/arc-raiders/hub.ts:360` (info version)

**Interfaces:**
- Consumes: `useAddons`, `takeAddonTab`, `requestAddonTab`, `AddonViewProps` (import from `../../apps/widget/src/addons.ts` and `types.ts`; the build maps them to `libs.addons`).

- [ ] **Step 1:** `ArcView`: `Page` becomes `"raid" | "conditions" | \`addon:${string}\``; `tabs` appends one `Tab` per `useAddons("arc-raiders")` (`label: a.tab.label()`). For an add-on page render `<a.View Frame={Frame} inRaid={live} />`, where `Frame` renders the existing `<ArcBackdrop/>`, `<Top tabs … right={props.right}>`, `props.children` and `<Hints hints={props.hints ?? []} right={props.right ? undefined : credit line}>` with the same classes as the other pages. On mount and when `takeAddonTab("arc-raiders")` returns an id, switch to that tab. A match start still forces the Raid page.
- [ ] **Step 2:** `ArcIsland`: when it has nothing live to show, render the first add-on `Island` that renders (pass `onOpen={() => { requestAddonTab("arc-raiders", a.id); onOpen(); }}`). While RaiderFlare is on screen on another tab, the same add-on islands show in the top bar's right slot (the shell hides a module's island while it is the active one).
- [ ] **Step 3:** `pnpm modules:build arc-raiders` and `pnpm typecheck` pass. With no add-on installed, RaiderFlare looks exactly as 1.6.3 (screenshot both tabs).
- [ ] **Step 4:** Commit `RaiderFlare 1.7.0: tabs and island for add-ons`.

### Task 5: FlareSync logic (pure)

**Files:**
- Create: `modules/flaresync/types.ts`, `modules/flaresync/compute.ts`
- Test: `apps/hub/test/flaresync.test.ts` (imports `../../../modules/flaresync/compute.ts`)

**Interfaces:**
- Produces (`types.ts`), the state the Edge receives:

```ts
export const FLARE_ID = "flaresync";
export type Text = { en: string; fr?: string };
export interface ItemRef { id: string; name: Text; rarity?: string; img?: string /* /m/flaresync/img/<id> or undefined */ }
export interface NeedReason { kind: "quest" | "workshop" | "project"; label: Text; qty: number }
export interface NeededItem extends ItemRef { need: number; have: number; reasons: NeedReason[] }
export interface Verdict extends ItemRef { kind: "keep" | "sell" | "recycle"; qty: number; sell: number; materials: number; stackValue: number }
export interface QuestRow { id: string; name: Text; trader: string; map?: string; done: number; total: number; xp: number; ready: boolean; steps: { text: Text; done: boolean }[]; rewards: (ItemRef & { qty: number })[] }
export interface RaidRow { id: string; map: string; at: number; durationS?: number; outcome: "extracted" | "died" | "unknown"; killedBy?: string; profit?: number; value?: number; xp?: number; kills?: number; damage?: number; loot: (ItemRef & { qty: number })[] }
export interface StationRow { id: string; name: Text; level: number; max: number }
export interface FlarePopup { key: string; kind: "quest-step" | "quest-ready" | "station" | "raid"; text: Text }
export type FlareSetup = "keys-missing" | "keys-invalid" | "app-key-rejected" | "user-key-rejected" | "scope-missing" | "ok";
export interface FlareState {
  setup: FlareSetup; setupDetail?: Text; missingScopes?: string[];
  fetchedAt?: number; error?: string; retryAt?: number;
  profile?: { name: string; level: number };
  counters?: { ready: number; quests: number; toFind: number; toFindItems: number; stash: number; stashValue: number };
  needed: NeededItem[]; owned: NeededItem[]; verdicts: Verdict[]; quests: QuestRow[]; completedQuests: number;
  raids: RaidRow[]; raidSummary?: { profit: number; avgProfit: number; perMap: Record<string, number> };
  stations: StationRow[]; popups: FlarePopup[];
}
```

- Produces (`compute.ts`):
  - `neededItems(pub: PublicData, user: UserData): { needed: NeededItem[]; owned: NeededItem[] }`
  - `verdicts(pub: PublicData, user: UserData, needed: NeededItem[]): Verdict[]`
  - `popupsBetween(prev: FlareState | undefined, next: FlareState): FlarePopup[]`
  - `PublicData` = `{ items: Map<string, PubItem>; quests: PubQuest[]; hideout: PubStation[]; projects: PubProject[] }` and `UserData` = normalized user endpoints (`stash: {itemId, qty}[]`, `loadout: {itemId, qty}[]`, `questsDone: Set<string>`, `questProgress: Map<string, number>`, `stations: Map<string, number>`, `projectPhasesDone: Map<string, number>`, `rounds: RaidRow[]`), both defined in `types.ts` by this task.

Rules (from the spec): needed = remaining `requiredItemIds` of quests not done + every level above the station's current level + project phases not done; have = stash + loadout; an item with need ≤ have goes to `owned`. Verdict: needed and not fully owned → `keep`; else `sell` if `value ≥ Σ recyclesInto[q] × value(q)` else `recycle`; `stackValue = qty × value`; sorted by `stackValue` desc. Popups compare quest `done` counts, `ready`, station levels, and the newest raid id; none on the first state (`prev` undefined).

- [ ] **Step 1: Tests** on small hand-written `PublicData` / `UserData` (3–5 items, 2 quests, 1 station):
  - `neededItems`: quest needing `fabric ×30` with 12 in stash and 3 in loadout → `{ need: 30, have: 15 }` with one quest reason; station at level 1 of 3 lists levels 2 and 3 requirements; a done quest contributes nothing; need ≤ have lands in `owned`.
  - `verdicts`: item value 5500 recycling into 2 × 1375 → `sell`, `materials: 2750`; value 100 recycling into 1 × 400 → `recycle`; an item still needed → `keep`; an unknown item id → absent from verdicts and no throw (Review Focus 3).
  - `popupsBetween`: `undefined → state` gives `[]`; quest 0/2 → 1/2 gives one `quest-step`; station 2 → 3 gives one `station`; a new first raid id gives one `raid`.
- [ ] **Step 2:** Run, fail. **Step 3:** Implement. **Step 4:** Pass.
- [ ] **Step 5:** Commit `FlareSync: needed items, verdicts, pop-ups`.

### Task 6: FlareSync hub module (API, keys, refresh, cache, images)

**Files:**
- Create: `modules/flaresync/api.ts`, `modules/flaresync/hub.ts`, `modules/flaresync/module.json`
- Test: `apps/hub/test/flaresync.test.ts`

**Interfaces:**
- Consumes: Task 5.
- Produces: hub module `flaresync` with actions `state` → `FlareState`, `refresh` → `FlareState` (throws `ModuleError` "Next refresh possible at HH:MM" while rate limited), `match-ended` → `null` (schedules retries at +1, +2, +3, +5 min until a new round id), `open-keys` → `null` (creates `keys.json` from the template if missing and opens it in Notepad); event `state` → `FlareState`; HTTP `GET /img/<itemId>` serves the cached image (fetched once from the item's `imageFilename`, only if its host is `cdn.arctracker.io`).
- `api.ts`: `createApi(opts: { fetch: typeof fetch; keys: () => Keys | undefined; now(): number })` with `getPublic(path)` and `getUser(path)`; parses `{ data, meta }`, maps 401 → `user-key-rejected` or `app-key-rejected` from `error.code`/message, 403 → `scope-missing` (scope from the message), 404 → `null` (no data), 429 / remaining 0 → stores `retryAt` from `X-RateLimit-Reset` and throws.
- `keys.json` format: `{ "appKey": "arc_k1_…", "userKey": "arc_u1_…" }`; `parseKeys(raw: string): { keys?: Keys; setup: FlareSetup; detail?: Text }` trims spaces and quotes, detects swapped keys and wrong prefixes.
- `module.json`: id `flaresync`, name `"FlareSync"`, version `1.0.0`, `addonOf: "arc-raiders"`, `addonOfMin: "1.7.0"`, `minHub` per Global Constraints, description en/fr in the style of RaiderFlare's (unofficial, "for ArcTracker users"), `build: { hub: "hub.ts", view: "view.ts", files: { "icon.svg": "icon.svg" } }`.

Refresh: every 10 min, on `state` when older than 2 min, on `refresh`, after `match-ended`. Public data cached in `ctx.dir/public.json`, refetched when older than 24 h. Last good `FlareState` saved to `ctx.dir/state.json` and loaded at start (Review Focus 2). Scopes asked: `profile:read stash:read loadout:read quests:read hideout:read projects:read rounds:read`.

- [ ] **Step 0 (needs the user):** ask the user to register their app and create their personal key with those scopes and put both in a `keys.json` in the scratchpad; with them, call each user endpoint once and save the answers **in the scratchpad only** (never in the repo). Write the normalizers (`toUserData`) from those real shapes; tests use small synthetic JSON shaped like them.
- [ ] **Step 1: Tests** with a fake `fetch`:
  - `parseKeys`: `'{"appKey":" \"arc_k1_x\" ","userKey":"arc_u1_y"}'` → ok; keys swapped → `keys-invalid` with a detail naming the swap; `appKey: "abc"` → detail mentions `arc_k1_`; invalid JSON → `keys-invalid` (Review Focus 1).
  - headers: every user call sends both headers; public calls send neither.
  - 401 → `setup: "user-key-rejected"`; 403 with a scope in the message → `scope-missing` and `missingScopes`.
  - 429 with `X-RateLimit-Reset` 10 min ahead → `retryAt` set, no fetch made by a `refresh` 1 min later (Review Focus 4).
  - `/rounds` 404 → `raids: []`, no `error` (Review Focus 5).
  - fetch rejecting at start with a saved `state.json` → `state` returns the saved data with `error` set (Review Focus 2).
  - a full refresh makes at most 8 user requests.
- [ ] **Step 2:** Run, fail. **Step 3:** Implement. **Step 4:** Pass; `pnpm modules:build flaresync` builds.
- [ ] **Step 5:** Commit `FlareSync: hub module (ArcTracker API, keys, refresh, cache, images)`.

### Task 7: FlareSync Edge side: registration, state, setup page, island, match end

**Files:**
- Create: `modules/flaresync/view.ts`, `modules/flaresync/store.ts`, `modules/flaresync/FlareSyncView.tsx`, `modules/flaresync/SetupPage.tsx`, `modules/flaresync/island.tsx`, `modules/flaresync/icon.svg`, `modules/flaresync/flaresync.css`

**Interfaces:**
- Consumes: `registerAddon` / `AddonViewProps` (Task 3), hub actions (Task 6), `ARC_ID` raid event `"raid"` (`ArcRaid.stats.inMatch`).
- Produces: `useFlare(): FlareState | undefined`, `flareRequest(action)`, `FlareSyncView(props: AddonViewProps)`.

- [ ] **Step 1:** `view.ts` calls `window.RaidtechEdge.registerAddon({ id: "flaresync", parent: "arc-raiders", tab: { label: () => "FlareSync" }, View: FlareSyncView, Island: FlareIsland })`. `store.ts` follows `state` like RaiderFlare's store and, at load, subscribes to `hub.on(ARC_ID, "raid")`: `inMatch` 1 → anything else sends `match-ended` once.
- [ ] **Step 2:** `FlareSyncView`: when `setup !== "ok"` render `SetupPage` inside `Frame` (the two steps with ArcTracker's exact menu names from the spec, the scopes list, the problem detail, a button "Enter my keys" / "Saisir mes clés" → `open-keys`); else a segmented control Home / Needed items / Sell or recycle / Quests / Raids (fr: Accueil / Objets requis / Vendre ou recycler / Quêtes / Raids), the hints Refresh (disabled with the time while `retryAt`), and right text "synced X ago" / "Not updated: …".
- [ ] **Step 3:** `FlareIsland` shows the newest unseen `popups` entry for 6 s each, then nothing; seen keys kept in memory.
- [ ] **Step 4:** Build and install into a temp `RAIDTECH_EDGE_HOME` with RaiderFlare 1.7.0; preview: the tab appears, setup page shows with no keys, `open-keys` opens Notepad, valid keys switch to the pages. Screenshot.
- [ ] **Step 5:** Commit `FlareSync: Edge side, setup page, island`.

### Task 8: FlareSync pages in ArcTracker's look

**Files:**
- Create: `modules/flaresync/pages/Home.tsx`, `Needed.tsx`, `SellRecycle.tsx`, `Quests.tsx`, `Raids.tsx`
- Modify: `modules/flaresync/flaresync.css`

Content per page is the spec's list (Home counters + last raid + workshop; Needed with All/Quests/Workshop/Projects chips, the four sorts and a collapsed "Fully owned"; Sell or recycle with the sentence "Sell · sells for X; its materials are worth Y" and stack value; Quests ready / in progress with expandable steps and rewards + completed count; Raids summary + list + detail). Layout is horizontal for 2560×720: cards side by side, lists in columns, horizontal scroll where needed. Colors and shapes from the spec's Look paragraph as CSS variables at the top of `flaresync.css` (`--fs-bg #111`, `--fs-card #1a1b1e`, amber accent, green, red); rarity stripe colors per rarity. Lite mode: no shadows/animations (`html.lite`).

- [ ] **Step 1:** Build each page against the real state from Task 7's install.
- [ ] **Step 2:** Screenshots of the five pages on the Xeneon (or the hub's window at 2560×720) and of one pop-up; compare with ArcTracker's app side by side for colors and chips.
- [ ] **Step 3:** Commit `FlareSync: Home, Needed items, Sell or recycle, Quests, Raids`.

### Task 9: Release

- [ ] **Step 1:** In a clean worktree: bump hub version, build the exe, `pnpm modules:build arc-raiders flaresync`, publish both in `raidtech-edge-modules` (catalogue), hub GitHub release (English notes: add-on modules), RaiderFlare 1.7.0 and FlareSync 1.0.0 entries in the raiderflare repo's changelog/README (FlareSync section with the two-key setup).
- [ ] **Step 2:** On the user's real install: update hub, update RaiderFlare, install FlareSync from RaiderFlare's sheet, enter keys, play one raid; check that the raid appears after the match without touching anything and that a pop-up shows. Report what was seen.
- [ ] **Step 3:** Update memory notes (naming, data sources) with the release versions.
