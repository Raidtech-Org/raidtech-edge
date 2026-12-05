# EdgePlay view modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give EdgePlay eight selectable views (5 classic, 3 creative), a Settings page with an illustrated card per view
and an Animations switch, and one-shot animations, all remembered by the hub.

**Architecture:** The hub stores `view` and `animations` in `state.json` and adds landscape `header` art. The Edge keeps
its shell (top bar, sheet, states) and picks one view component from `views/` by `state.view`; every view gets the same
props. Pure logic (lead game order, view memory, calm class, Lunes orbit geometry and conveyor) lives in plain `.ts`
files tested with `node --test`; components are checked by typecheck, build and screenshots on the dev hub.

**Tech Stack:** Node ≥ 24 (TS type stripping, `node --test`), Preact + TSX, esbuild via `modules/build.mjs`, CSS in
container units.

**Spec:** `docs/superpowers/specs/2026-12-05-edgeplay-views-design.md` (builds on
`docs/superpowers/specs/2026-12-05-game-launcher-edge-design.md`).

## Global Constraints

- Work on branch `edgeplay` (worktree `X:\Dev\Raidtech Edge\.claude\worktrees\edgeplay`). Other sessions use the main
  checkout: touch only `modules/edgeplay/`, `apps/hub/test/edgeplay-*`, and the docs named in Task 9.
- Module imports allowed by the build only: Preact, `apps/widget/src/{hooks.ts,hub.ts,i18n.ts,icons.tsx,shell/nav.ts,shell/Slider.tsx}`,
  hub `i18n.ts`, `module.ts`, `runtime.ts`. Never import from `modules/arc-raiders/`.
- Every visible text through `tr("English", "Français")`. View names: Featured / À la une, Full grid / Grille complète,
  Shelf / Étagère, Carousel / Carrousel, List / Liste, Cartridges / Cartouches, Horizon / Horizon, Moons / Lunes; groups
  Classic / Classiques, Creative / Créatives; page Settings / Réglages; sections View / Vue, Display / Affichage.
- `ViewId` = `"featured" | "grid" | "shelf" | "carousel" | "list" | "cartridges" | "horizon" | "moons"`; default
  `"featured"`; `animations` default `true`.
- Sizes in container units; touch targets ≥ 64 px on the device; must work from 360 px to 2560 px, lying (2560×720) and
  standing (720×2560).
- Motion: one-shot only, ≤ 400 ms, `transform`/`opacity` only, never looping, no blur, no animated filters. Off when Lite
  (`useLite`) is on **or** `animations` is false, except the press dip (state feedback). The existing running-dot pulse
  of v1 stays as it is (already off when calm).
- Never press Play / Jouer on the dev hub: it launches real games on this PC.
- Commands: tests `pnpm --filter hub test` (or `node --test apps/hub/test/edgeplay-*.test.ts`), types `pnpm typecheck`,
  build `pnpm modules:build edgeplay`.
- Visual check (UI tasks): `$env:RAIDTECH_EDGE_HOME='.dev-home'; pnpm modules:build edgeplay --install`, build the
  widget once (`pnpm --filter widget build`), start the `hub-dev` preview, open EdgePlay; screenshots lying 2560×720 and
  standing 720×2560 (scaled is fine), with Lite on and off.

## Review Focus

1. **Lunes with a library that changes while open** (a game installed or hidden while the orbit is turned): the orbit
   must keep a valid offset and centre, never show a game twice nor an empty gap. → Task 3 test
   `conveyor survives the count changing`, Task 8 clamps memory on new state.
2. **Very few games** (0, 1, 2) in Carousel, Horizon, Lunes, Cartridges: no crash, sensible layout, Play reachable. →
   Task 3 test `1 and 2 games`, Task 6/7/8 visual checks with 1–2 games (hide the others on the dev hub).
3. **Remembered selection pointing at a game that disappeared** (uninstalled or hidden while its sheet was open): fall
   back to the lead game. → Task 2 test `memory falls back when the game is gone`.
4. **Old `state.json`** (v0.1, no `view` / `animations`) and garbage values: defaults, no throw. → Task 1 tests.
5. **Lite turned on while a momentum glide or a view transition runs**: motion stops at once and settles. → Task 8
   (momentum loop checks calm every frame), Task 4 (transition class removed when calm).

---

### Task 1: Hub — view and animations options, header art

**Files:**
- Modify: `modules/edgeplay/types.ts`, `modules/edgeplay/library.ts`, `modules/edgeplay/hub.ts`,
  `modules/edgeplay/steam.ts`, `modules/edgeplay/epic.ts`
- Test: `apps/hub/test/edgeplay-library.test.ts`, `apps/hub/test/edgeplay-hub.test.ts`,
  `apps/hub/test/edgeplay-steam-read.test.ts`, `apps/hub/test/edgeplay-epic.test.ts`

**Interfaces:**
- Produces (types.ts): `export type ViewId = ...` (Global Constraints), `export const VIEW_IDS: readonly ViewId[]` in
  that order, `Game.art.header?: string`, `GameView.header?: string`, `EdgePlayState.view: ViewId`,
  `EdgePlayState.animations: boolean`.
- Produces (library.ts): `Saved.view: ViewId`, `Saved.animations: boolean`.
- Produces (hub action): `options { view?: ViewId, animations?: boolean }` → new `EdgePlayState` (and `changed` event).

- [ ] **Step 1: Write the failing tests**
  - library: `parseSaved defaults view and animations` — `parseSaved({})` → `view: "featured"`, `animations: true`;
    `parseSaved({ view: "moons", animations: false })` keeps both; `parseSaved({ view: "nope", animations: "yes" })` →
    defaults. `toViews maps header` — a game with `art.header` gets `header` = the art URL.
  - hub: `options sets view and animations` — `handle("options", { view: "list" })` returns state with `view: "list"`,
    broadcasts `changed`, and the saved file holds it; `{ animations: false }` alone leaves `view` as it was;
    `{ view: "nope" }`, `{ animations: 1 }`, `{}` and `null` throw (the module's invalid error). `state` includes
    `view` and `animations` (defaults on a fresh home).
  - steam-read: `header art` — a fixture app folder with `library_header.jpg` (and one with only
    `library_header_french.jpg`) gives `art.header`; none → undefined.
  - epic: the game whose catalogue has `DieselGameBox` gets `art.header` equal to its `art.hero` file.
- [ ] **Step 2: Run them, expect FAIL** — `node --test apps/hub/test/edgeplay-*.test.ts`.
- [ ] **Step 3: Implement**
  - steam.ts: `ArtKind` adds `"header"`: exact `["library_header.jpg"]`, suffixed `/^library_header_.+\.jpg$/i`;
    `readSteam` sets `art.header`.
  - epic.ts: set `art.header = art.hero` when the hero came from `DieselGameBox`.
  - library.ts: parse with the same tolerance as `sort`; `toViews` maps `header`.
  - hub.ts: `snapshot()` adds `view`, `animations`; new `case "options"` (validate every given key, at least one key,
    then `commit()`).
- [ ] **Step 4: Run tests, expect PASS**; `pnpm typecheck` clean.
- [ ] **Step 5: Commit** — `EdgePlay views: hub options and header art`.

### Task 2: Edge pure logic — lead order, view memory, calm

**Files:**
- Create: `modules/edgeplay/viewlogic.ts`
- Modify: `modules/edgeplay/store.ts` (use `calmClass`)
- Test: `apps/hub/test/edgeplay-viewlogic.test.ts`

**Interfaces:**
- Produces:
  - `leadFirst(list: GameView[], runningId: string | undefined, hiddenTab: boolean): GameView[]` — moves the lead game
    (running, else greatest `lastPlayed`; ties keep list order; none played → list unchanged) to index 0, others keep
    their order. Hidden tab → list unchanged.
  - `interface ViewMemory { selected?: string; offset?: number; slot?: string; scroll?: number }`
  - `memoryFor(key: string): ViewMemory` — one module-level object; a different key than last time returns a fresh
    one. Key = `${view}|${sort}|${tab}`.
  - `pickSelected(list: GameView[], memory: ViewMemory): GameView | undefined` — the remembered game if still in
    `list`, else `list[0]`.
  - `calmClass(lite: boolean, animations: boolean | undefined): "" | " ep-calm"` — calm when lite or
    `animations === false`.
- store.ts: `useCalm()` keeps its signature, now `calmClass(useLite(), useEdgePlay()?.animations)`.

- [ ] **Step 1: Write the failing tests** — `leadFirst puts the running game first`, `leadFirst picks the most recent
  whatever the sort` (list sorted by name, lead = latest `lastPlayed`), `leadFirst leaves the hidden tab and an
  unplayed library alone`, `memoryFor resets on a new key and keeps on the same key`, `memory falls back when the game
  is gone` (`pickSelected` with an id not in the list → `list[0]`; empty list → undefined), `calmClass` truth table.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** in `viewlogic.ts` (no Preact import, so node can test it); wire `useCalm`.
- [ ] **Step 4: Run, expect PASS**; typecheck.
- [ ] **Step 5: Commit** — `EdgePlay views: lead order, view memory, calm`.

### Task 3: Lunes geometry and conveyor (pure)

**Files:**
- Create: `modules/edgeplay/orbit.ts`
- Test: `apps/hub/test/edgeplay-orbit.test.ts`

**Interfaces:**
- Produces:
  - `interface Rect { x0: number; x1: number; y0: number; y1: number }`
  - `interface OrbitPlan { w; h; vertical: boolean; moon: number; labelW: number; labelH: number; center: { x; y;
    size: number; labelW: number; labelH: number }; ellipse: { cx; cy; rx; ry }; length: number; slots: number;
    fallback: boolean }` (all numbers, px of the view's box)
  - `planOrbit(w: number, h: number): OrbitPlan` — `vertical = h > w`.
  - `pointAt(plan: OrbitPlan, u: number): [number, number]` — `u` is arc length from the gate, wraps; u = 0 is the
    bottom of the ellipse; increasing u goes clockwise on screen.
  - `moonRect(plan, x, y): Rect`, `centerRect(plan): Rect`, `overlap(a: Rect, b: Rect): boolean` (rects include the
    margin, so touching counts).
  - `placeMoons(plan: OrbitPlan, count: number, offset: number): { index: number; u: number; x: number; y: number;
    opacity: number }[]` — `count` = games other than the centre, `offset` in places (float). If `count ≤ slots - 1`:
    closed ring, every index once, spacing `length / count`, opacity 1. Else conveyor: spacing `length / slots`, the
    `slots` items `k = ceil(offset) … ceil(offset)+slots-1` at `u = (k - offset) * spacing`, `index = k mod count`,
    opacity `clamp(min(u, length - u) / (spacing / 2), 0, 1)`.
- Geometry rules (from the spec and the validated mockup): moon diameter starts at `clamp(round(min(w, h) * 0.14), 64,
  120)`; name plate one line, `labelH ≈ 0.3 × moon`, `labelW ≈ 2.6 × moon`; margin ≥ 6 px. Lying: centre inside the
  ellipse, size ≈ 2 × moon. Standing: centre at the top, ellipse in the area below it. Ellipse fills the free area so
  every moon rect stays inside the box. `slots` = the largest K (≤ 60) such that K rects evenly spaced by arc length
  overlap neither each other nor the centre rect at 24 phases in [0, 1). If K < 3, shrink the moon by 8 px steps down
  to 64 and retry; still < 3 → `fallback: true`.
- Arc length by sampling the ellipse (≥ 1440 points) with binary search in `pointAt`.

- [ ] **Step 1: Write the failing tests**
  - `no overlap anywhere`: for (w, h) in `[2560,620] [1920,520] [1280,360] [720,2460] [600,1600] [360,900] [900,360]`,
    for counts `1, 2, 3, slots-1, slots, 40, 200`, for 24 offsets in [0, 3): every pair of placed rects with opacity
    > 0.05, and each with `centerRect`, do not overlap; every rect is inside `[0,w]×[0,h]`.
  - `Xeneon sizes fit enough moons`: `planOrbit(2560, 620).slots >= 10`, `planOrbit(720, 2460).slots >= 8`,
    `fallback` false for both; `planOrbit(360, 120).fallback === true`.
  - `conveyor shows each game once`: count 40 → no `index` twice among items with opacity > 0.
  - `gap across the gate equals the spacing`: in conveyor mode the first and last item are `length - (u_last - u_first)
    ≈ spacing` apart in arc length.
  - `closed ring spreads evenly`: count 5 with slots ≥ 6 → consecutive `u` differ by `length / 5`.
  - `1 and 2 games`: count 1 and 2 place 1 and 2 items, no overlap.
  - `conveyor survives the count changing`: `placeMoons(plan, 40, 17.3)` then `placeMoons(plan, 12, 17.3)` and
    `placeMoons(plan, 3, 17.3)` → valid indexes `< count`, no duplicates.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `orbit.ts`** (pure, no DOM).
- [ ] **Step 4: Run, expect PASS** (keep the test under ~5 s: cache the arc table per plan).
- [ ] **Step 5: Commit** — `EdgePlay views: Lunes orbit geometry`.

### Task 4: Shell, Shelf view, Settings page, shared motion

**Files:**
- Create: `modules/edgeplay/views/types.ts`, `modules/edgeplay/views/index.ts`, `modules/edgeplay/views/Shelf.tsx`,
  `modules/edgeplay/Settings.tsx`, `modules/edgeplay/illustrations.tsx`, `modules/edgeplay/play.ts`,
  `modules/edgeplay/views/views.css`
- Modify: `modules/edgeplay/EdgePlayView.tsx`, `modules/edgeplay/GameSheet.tsx`, `modules/edgeplay/edgeplay.css`

**Interfaces:**
- Consumes: Task 1 state fields and `options` action; Task 2 `leadFirst`, `memoryFor`, `pickSelected`, `useCalm`.
- Produces:
  - `views/types.ts`: `interface ViewProps { games: GameView[]; running: Running | null; calm: string; memory:
    ViewMemory; open(id: string): void; play(game: GameView): void; busy: boolean }`.
  - `views/index.ts`: `VIEWS: Record<ViewId, { View: ComponentType<ViewProps>; group: "classic" | "creative"; lead:
    boolean; name(): string; line(): string }>` in `VIEW_IDS` order. `lead: true` for featured, carousel, horizon,
    moons: the shell passes them `leadFirst(list, runningId, hiddenTab)`; the others get the list as it is. Until Tasks 5–8 land, ids without a component map to `Shelf`.
  - `play.ts`: `usePlay(): { play(game: GameView): void; busy: boolean }` — the sheet's launch path moved here (toast
    "Starting …" when not running, `act("launch")`, busy while pending). `GameSheet` uses it.
- Behaviour:
  - Top bar: existing title, sort tabs, Surprise me, plus a gear button (≥ 64 px) at the end → Settings page.
  - Settings page: back button; **View** section with **Classic** and **Creative** groups, one card per view (its
    illustration from `illustrations.tsx`, name, one line), active one marked, tap → `act("options", { view })`, page
    stays; **Display** section with an **Animations** switch → `act("options", { animations })`, and when Lite is on a
    note "Lite mode already turns motion off" / "Le mode Lite coupe déjà les animations". Lying: cards in a row
    (scroll if needed); standing: one column.
  - `illustrations.tsx`: 8 small still inline SVGs (`viewBox` lying ratio), EdgePlay colours, drawn shapes only (no
    user art), each recognisable: featured = big panel + small covers; grid = 2 rows of wide banners; shelf = row of
    portrait covers; carousel = big middle cover, smaller sides; list = lines with a thumb and a button; cartridges =
    cartridges + console slot; horizon = curve + satellites, one raised; moons = centre circle + ring of circles.
  - The current shelf becomes `views/Shelf.tsx` unchanged in look (Tile, badges, running clock).
  - Shared motion (in `views.css` / `edgeplay.css`, all under the calm rule): view switch = new view fades/slides in;
    library open = covers arrive with a short stagger, once per mount; sheet rises from the bottom; press dip on any
    game (kept when calm).
  - Memory key `${view}|${sort}|${tab}` via `memoryFor`; scroll position restored for scrolling views.

- [ ] **Step 1: Implement** the files above; `EdgePlayView` renders `VIEWS[state.view].View`.
- [ ] **Step 2: Verify** — `pnpm typecheck`, `pnpm modules:build edgeplay`, `node --test apps/hub/test/edgeplay-*.test.ts`
  all pass.
- [ ] **Step 3: Visual check** (Global Constraints): Settings page lying and standing, switching view (all map to
  Shelf for now), Animations off and Lite on show no motion; sheet still works; Back from a sheet keeps the scroll.
- [ ] **Step 4: Commit** — `EdgePlay views: shell, Shelf, Settings page`.

### Task 5: Classic views — Featured, Full grid, List

**Files:**
- Create: `modules/edgeplay/views/Featured.tsx`, `modules/edgeplay/views/Grid.tsx`, `modules/edgeplay/views/List.tsx`
  (styles in `views/views.css` or one CSS per view)
- Modify: `modules/edgeplay/views/index.ts`

**Interfaces:** Consumes `ViewProps`, `Cover` (export from `views/Shelf.tsx` or a small `cover.tsx`), `SessionClock`,
`formatDuration`, `formatAgo`, `formatSize`.

- Featured: `games[0]` big (hero, else cover; logo, else name), **Play** / "Bring to front" when running → `play()`,
  playtime and last played; the rest as smaller covers beside (lying) / below (standing), scrolling; tap → `open()`.
- Full grid: `header` banners (fallback: cover centred on a tinted band, then letter tile), rows sized so the library
  fits without scrolling when it can (2 rows lying, as many as fit standing), never below 64 px touch height; else
  scroll.
- List: line = small cover, name, playtime, last played, size, Play at the end (`play()`), line tap → `open()`; two
  columns lying when ≥ ~1600 px wide, one standing.
- All three: running clock, favorite and update badges, press dip, stagger on mount (calm rule).

- [ ] **Step 1: Implement** and register in `VIEWS`.
- [ ] **Step 2: Verify** — typecheck, build.
- [ ] **Step 3: Visual check** — each view lying and standing, with the real library and with the Hidden tab; a game
  with no header (fallback shows).
- [ ] **Step 4: Commit** — `EdgePlay views: Featured, Full grid, List`.

### Task 6: Carousel and Horizon

**Files:**
- Create: `modules/edgeplay/views/Carousel.tsx`, `modules/edgeplay/views/Horizon.tsx`
- Modify: `modules/edgeplay/views/index.ts`

**Interfaces:** Consumes `ViewProps`, `pickSelected` (selection in `memory.selected`, start = `games[0]`).

- Carousel: selected cover big in the middle with name, playtime and Play under it; neighbours smaller on each side;
  swipe (horizontal lying, vertical standing) or side arrows (≥ 64 px) move one game; tap a side cover → it comes to the
  middle; tap the middle → `open()`. Moves glide (calm: jump). 1 game: only the middle; 2 games: middle + one side.
- Horizon: planet curve along the bottom (lying) — standing layout is the builder's call with Play at a fixed place;
  satellites on an orbit above; the one at the zenith is selected (larger, name shown); **Play** at a fixed place under
  it; swipe or arrows move along the orbit; tap another satellite → it comes to the zenith; tap the selected → `open()`.
  Satellites never overlap (fixed angular spacing from the satellite size). 1–2 games: sensible layout, Play reachable.
- Both: the selection survives the sheet (memory) and falls back via `pickSelected`.

- [ ] **Step 1: Implement** and register.
- [ ] **Step 2: Verify** — typecheck, build.
- [ ] **Step 3: Visual check** — lying and standing, full library and 1–2 games (hide the rest on the dev hub, then
  unhide), Lite on.
- [ ] **Step 4: Commit** — `EdgePlay views: Carousel, Horizon`.

### Task 7: Cartridges

**Files:**
- Create: `modules/edgeplay/views/Cartridges.tsx`
- Modify: `modules/edgeplay/views/index.ts`

- A rack of cartridges (cover as label, name readable) and a console with a slot. Tap a cartridge → it slides into the
  slot (calm: appears there); the console shows name, playtime, **Play** (`play()`) and **Sheet** (`open()`). Never
  launches on insertion. Slot content in `memory.slot` (falls back to empty if the game is gone). Lying: rack beside
  the console; standing: rack above, console at the bottom. Rack scrolls when needed.

- [ ] **Step 1: Implement** and register.
- [ ] **Step 2: Verify** — typecheck, build.
- [ ] **Step 3: Visual check** — lying, standing, insert, Back from the sheet keeps the cartridge, 1 game.
- [ ] **Step 4: Commit** — `EdgePlay views: Cartridges`.

### Task 8: Moons

**Files:**
- Create: `modules/edgeplay/views/Moons.tsx`
- Modify: `modules/edgeplay/views/index.ts`

**Interfaces:** Consumes Task 3 (`planOrbit`, `placeMoons`, `pointAt`), `ViewProps`, `memory.selected` (centre) and
`memory.offset`.

- Measures its box (ResizeObserver) → `planOrbit(w, h)`; `fallback` → render the List view instead.
- Centre: selected game (start `games[0]`), big, name under it; tap → `open()`. Thin progress ring around it =
  `offset mod count / count`.
- Moons from `placeMoons(plan, count, offset)`: art = hero cropped to a circle (`object-fit: cover`), else cover, else
  letter tile; name on one line under it on a dark plate, ellipsis. Games other than the centre keep the list order;
  tap a moon → swap it with the centre (only these two change place; others stay).
- Gate: shown in conveyor mode, at `pointAt(plan, 0)`.
- Turning: pointer drag along the orbit (angle on the ellipse → arc length → places); release → momentum (decay per
  frame) then settle on the nearest whole place; rotate buttons (≥ 64 px) one place each; wheel turns. Calm: no
  momentum, no glide (follows the finger, settles at once); a frame loop that sees calm stops and settles. The frame
  loop runs only while gliding.
- New state from the hub (count changed): clamp, keep the centre if still there, else `pickSelected`.
- Positions update with `transform: translate()` (no layout per frame).

- [ ] **Step 1: Implement** and register.
- [ ] **Step 2: Verify** — typecheck, build, `node --test apps/hub/test/edgeplay-orbit.test.ts`.
- [ ] **Step 3: Visual check** — lying and standing; full library (conveyor), ≤ slots-1 games (closed ring), 1 game;
  drag, momentum, buttons, swap; Lite on; no visible overlap in any screenshot.
- [ ] **Step 4: Commit** — `EdgePlay views: Moons`.

### Task 9: Version, docs, full check

**Files:**
- Modify: `modules/edgeplay/module.json` (version `0.2.0`), `modules/edgeplay/hub.ts` (`info.version` `0.2.0`),
  `ROADMAP.md` (EdgePlay section: views and Settings page), `README.md` (EdgePlay row mentions the 8 views)

- [ ] **Step 1: Edit** version and docs.
- [ ] **Step 2: Verify** — `pnpm typecheck`, `node --test apps/hub/test/edgeplay-*.test.ts`, `pnpm modules:build
  edgeplay` all clean.
- [ ] **Step 3: Visual pass** — every view lying and standing on the dev hub, Settings switching between all eight,
  Animations off, Lite on.
- [ ] **Step 4: Commit** — `EdgePlay 0.2.0: views and Settings page`.
