# Lite mode and hub logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Lite mode" hub setting (off by default) that drops blurs and looping animations everywhere, and hub crash reasons that always reach `hub.log`, which keeps its history.

**Architecture:** `lite` joins `UiSettings` (hub-owned, pushed to every widget). The widget mirrors it as a `lite` class on `<html>`; a CSS section turns effects off; `useLite()` in the shared `hooks.ts` lets Edges (EdgeCord, RaiderFlare) treat lite as their "calm" mode. On the hub, `log.ts` rotates to `hub.old.log`, a small `crash.ts` installs process handlers in the worker, and the supervisor pipes the worker's stderr into the log.

**Tech Stack:** Node 24 (`node --test`, TS run directly), Preact widget, esbuild-built Edges (`modules/build.mjs`), pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-05-lite-mode-and-hub-logs-design.md`

## Global Constraints

- Lite mode defaults to **off**; the default look does not change.
- `repaint-nudge` (`apps/widget/src/styles.css:846-863`) stays active in lite mode.
- Log rotation threshold stays 1 MB (`1024 * 1024`); old file name `hub.old.log`, next to `hub.log`.
- Log writes stay synchronous (`appendFileSync`).
- UI strings go through `tr(en, fr)`. Labels: "Lite mode" / "Mode léger"; hint: "Lighter on the graphics card: no blur, no looping animations. Try it if the Xeneon lags or freezes." / "Plus léger pour la carte graphique : sans flou ni animations en boucle. À essayer si le Xeneon rame ou se fige."
- Names: PC app "Raidtech Edge Hub", screen "Xeneon", modules "Edges" (EdgeCord, RaiderFlare). Release notes in English.
- Expected situations (Discord not running, no player) stay silent in the log.

## Review Focus

1. **Rename of `hub.log` fails** (file locked by an editor or antivirus): logging must continue (fall back to truncating), never throw. → test in Task 1.
2. **A new Edge on an older hub** whose `hooks` lib has no `useLite`: the Edge must render as before (lite treated as off). → guarded in Tasks 5–6, checked by reading the built `view.js` in Task 5 step.
3. **Worker stderr arrives in chunks that split lines**, or ends without a newline: each line is logged whole, the tail is flushed on end. → test in Task 2.
4. **Lite toggled while a view is open** (Media artwork blur, RaiderFlare radar): effect changes at once without reload. → manual check in Task 4 and Task 6.
5. **An error thrown while logging inside the crash handler**: the worker still exits with code 1 so the supervisor restarts it. → test in Task 2.

---

### Task 1: Log rotation keeps history

**Files:**
- Modify: `apps/hub/src/log.ts:15-32`
- Test: `apps/hub/test/log.test.ts` (create)

**Interfaces:**
- Produces: `fileSink(file: string, maxBytes = 1024 * 1024, checkEvery = 200): Sink` — same signature plus optional `checkEvery` (number of writes between size checks). Rotation: rename `file` → `path.join(dirname(file), "hub.old.log")`, replacing it; if rename throws, `truncateSync(file, 0)`; if that throws, keep writing.
- Also export `type Sink` (tests and Task 2 use it).

- [ ] **Step 1: Write the failing tests** in `apps/hub/test/log.test.ts` (tmp dir via `fs.mkdtempSync`):
  - `rotates an oversized log at start into hub.old.log`: write 2 KB to `hub.log`, `fileSink(file, 1024)("info", "x")` → `hub.old.log` has the 2 KB, `hub.log` content is `"x\n"`.
  - `rotates while running`: `const s = fileSink(file, 1024, 5)`; call `s("info", "a".repeat(300))` 10 times → `hub.old.log` exists and `fs.statSync(file).size <= 1024 + 301 * 5`.
  - `keeps logging when the rename fails`: create a directory named `hub.old.log` (rename onto a non-empty dir fails: put a file inside it), oversized `hub.log` → `fileSink(file, 1024)("info", "y")` does not throw and `hub.log` ends with `"y\n"`.
- [ ] **Step 2: Run** `pnpm --filter @raidtech/edge-hub exec node --test test/log.test.ts` — expected: FAIL (no `hub.old.log`).
- [ ] **Step 3: Implement** in `log.ts`: a `rotate()` helper (stat → rename → fallback truncate, all in try/catch), called once at creation and every `checkEvery` writes. Update the doc comment.
- [ ] **Step 4: Run** the same command — expected: PASS. Then `pnpm --filter @raidtech/edge-hub test` — all pass.
- [ ] **Step 5: Commit** `git add apps/hub/src/log.ts apps/hub/test/log.test.ts` / `git commit -m "Hub: the log moves to hub.old.log past 1 MB, checked while running"`

### Task 2: Crash reasons reach the log

**Files:**
- Create: `apps/hub/src/crash.ts`
- Modify: `apps/hub/src/exe.ts:31` (worker branch), `apps/hub/src/main.ts` (dev entry), `apps/hub/src/supervisor.ts:25`
- Test: `apps/hub/test/crash.test.ts` (create)

**Interfaces:**
- Produces in `crash.ts`:
  - `crashHandlers(log: Logger, exit: (code: number) => void): { uncaught(err: unknown): void; rejection(reason: unknown): void }` — `uncaught` logs `"uncaught exception:"` + error (stack via `inspect`) at `error`, then calls `exit(1)` even if logging throws; `rejection` logs `"unhandled rejection:"` at `error` and does not exit.
  - `installCrashHandlers(log: Logger): void` — wires them to `process.on("uncaughtException" | "unhandledRejection")` with `exit = (c) => process.exit(c)`.
  - `pipeLines(stream: NodeJS.ReadableStream, onLine: (line: string) => void): void` — splits on `\r?\n`, buffers partial lines, flushes a non-empty tail on `end`, skips empty lines.
- Consumes: `Logger` from `log.ts`.

- [ ] **Step 1: Write the failing tests** in `apps/hub/test/crash.test.ts`:
  - `uncaught logs then exits 1`: fake logger collecting `error` args; `crashHandlers(log, (c) => codes.push(c)).uncaught(new Error("boom"))` → one error line containing `"boom"`, `codes` deep-equals `[1]`.
  - `uncaught still exits when logging throws`: logger whose `error` throws → `codes` deep-equals `[1]`, no throw out.
  - `rejection logs and does not exit`: `.rejection("nope")` → error logged containing `"nope"`, `codes` is `[]`.
  - `pipeLines joins split chunks and flushes the tail`: `PassThrough`; write `"ab"`, `"c\r\nde"`, `"\n\nf"`, then `end()` → lines deep-equal `["abc", "de", "f"]` (await `"end"`).
- [ ] **Step 2: Run** `pnpm --filter @raidtech/edge-hub exec node --test test/crash.test.ts` — expected: FAIL (module not found).
- [ ] **Step 3: Implement** `crash.ts`. Then:
  - `exe.ts`: in the `--worker` branch, `installCrashHandlers(logger("worker"))` before `runHub(...)`.
  - `main.ts` (dev entry): `installCrashHandlers(createLogger("hub"))` (console only: dev runs have a console).
  - `supervisor.ts:25`: `stdio: ["ignore", "ignore", "pipe"]`; `pipeLines(child.stderr!, (l) => log.warn("worker:", l))`.
- [ ] **Step 4: Run** `pnpm --filter @raidtech/edge-hub test` and `pnpm --filter @raidtech/edge-hub typecheck` — expected: PASS, no type errors.
- [ ] **Step 5: Commit** `git commit -m "Hub: a crash's reason and the worker's errors go to hub.log"` (files above).

### Task 3: Real failures stop being silent

**Files:**
- Modify: `apps/hub/src/modules/discord/index.ts`, `apps/hub/src/modules/launcher/index.ts`, `apps/hub/src/modules/launcher/icons.ts`, `apps/hub/src/modules/media/spotify.ts` (the `.catch(() => {})` / empty `catch {}` sites; find with `rg "catch\(\(\) => \{\}\)|catch \{\s*\}" apps/hub/src --type ts`)

- [ ] **Step 1:** For each site, decide: real failure (an action the user asked for failed, a save/write failed, a token refresh failed) → `.catch((err) => log.warn("<what failed>:", err))` using the module's existing logger; expected case (Discord/player absent, best-effort cleanup, icon not found for one app) → leave silent and add a one-line comment saying why if none exists.
- [ ] **Step 2: Run** `pnpm --filter @raidtech/edge-hub test` and `typecheck` — PASS.
- [ ] **Step 3: Commit** `git commit -m "Hub: failed Discord, launcher and Spotify actions are written to the log"`

### Task 4: Lite mode setting, hub and widget

**Files:**
- Modify: `packages/protocol/src/index.ts:99-106` (`UiSettings`)
- Modify: `apps/hub/src/app.ts:85-122`, `apps/hub/src/modules/ui/index.ts:85`
- Modify: `apps/widget/src/hooks.ts` (add `useLite`), `apps/widget/src/modules/registry.ts` (add `syncLite`), `apps/widget/src/main.tsx:15`, `apps/widget/src/shell/HubStatus.tsx:198-212`
- Create: `apps/widget/src/lite.css` (imported where `styles.css` is imported)
- Test: `apps/hub/test/ui.test.ts`

**Interfaces:**
- Produces: `UiSettings.lite?: boolean` (optional: absent on older hubs = off).
- Produces: `useLite(): boolean` exported from `apps/widget/src/hooks.ts` — true while `document.documentElement.classList.contains("lite")`, re-renders on change via one shared `MutationObserver` on `<html>` `class`.
- Produces: `syncLite(): void` in `registry.ts` — on every `"settings"` event and on reconnect, `document.documentElement.classList.toggle("lite", s.lite === true)`. Called next to `syncDockLayout()` in `main.tsx`.

- [ ] **Step 1: Write the failing test** in `ui.test.ts`: `set-settings` with `{ lite: true }` → response data includes `lite: true` and a `"settings"` event carries `lite: true`; `{ lite: "yes" }` is ignored.
- [ ] **Step 2: Run** `pnpm --filter @raidtech/edge-hub exec node --test test/ui.test.ts` — FAIL.
- [ ] **Step 3: Implement** hub side: protocol field with doc comment; `ui/index.ts` accepts `typeof p.lite === "boolean"`; `app.ts` `let lite = getSetting<unknown>("lite", false) === true`, included in `uiSettings()`, handled in `set()` like `blockMouse` (save, `log.info("lite mode: on|off")`, `settingsChanged()`).
- [ ] **Step 4: Run** hub tests + typecheck — PASS.
- [ ] **Step 5: Implement** widget side: `useLite`, `syncLite`, a `SettingRow` + `Switch` in `HubStatus.tsx` after the mouse row, shown whenever `settings` exists (not only `inHubWindow()`), copy from Global Constraints, `onChange={(on) => change({ lite: on })}`.
- [ ] **Step 6: Write `lite.css`**: rules under `html.lite` that set `filter: none` on blurred elements, replace `backdrop-filter` with `none` plus an opaque-enough background (reuse the element's existing background color variable at higher alpha), and `animation: none` on looping (`infinite`) animations of the widget core (find with `rg "infinite|blur\(|backdrop-filter" apps/widget/src --glob "*.css"`, excluding `modules/discord`, handled in Task 5). Never touch `.shell::after`.
- [ ] **Step 7: Verify** `pnpm typecheck` and `pnpm build` pass. Open the widget in the preview (dev hub on its usual port), toggle Lite mode in the hub panel with Media playing: the artwork blur disappears at once, toggling back restores it; `getComputedStyle(document.querySelector(".shell"), "::after").animationName` is still `repaint-nudge`.
- [ ] **Step 8: Commit** `git commit -m "Lite mode: a hub setting, off by default, without blur or looping animations"`

### Task 5: EdgeCord follows lite mode

**Files:**
- Modify: `apps/widget/src/modules/discord/DiscordView.tsx:133,186`, `apps/widget/src/modules/discord/island.tsx:223,251`, `apps/widget/src/modules/discord/discord.css` / `island.css` (any `blur(` / `backdrop-filter` / `infinite` left on with calm), `modules/discord/module.json` (version 1.2.1 → 1.2.2)

**Interfaces:**
- Consumes: `useLite` from `../../hooks.ts` (shared lib `hooks`). Guard for older hubs: `const liteHook = typeof useLite === "function" ? useLite : () => false;` at module level, call `liteHook()` inside the component.

- [ ] **Step 1: Implement**: `calm` class when `!animations || lite`; in CSS, add `html.lite` rules for EdgeCord's blurs/backdrop-filters (same treatment as Task 4 step 6).
- [ ] **Step 2: Verify** `pnpm modules:build discord` succeeds, and the built `modules/dist/discord/view.js` reads `useLite` from `window.RaidtechEdge.libs`/hooks with the `typeof` guard intact (grep the output).
- [ ] **Step 3: Commit** `git commit -m "EdgeCord 1.2.2: follows the hub's Lite mode (no animations, no blur)"`

### Task 6: RaiderFlare follows lite mode

**Files:**
- Modify: `modules/arc-raiders/store.ts:143-144` (`calmClass`), `modules/arc-raiders/RadarBackdrop.tsx:210-215` (`ArcBackdrop`), `modules/arc-raiders/arc.css` (`html.lite` rules for `backdrop-filter` at ~1572/1656), `modules/arc-raiders/module.json` (1.6.2 → 1.6.3)

**Interfaces:**
- Consumes: `useLite` from `../../apps/widget/src/hooks.ts` with the same `typeof` guard as Task 5.
- Produces: `calmClass(s: ArcState | undefined, lite: boolean): string` — `" ar-calm"` when `s?.raid.animations === false || lite`. Update every caller to pass `liteHook()`.

- [ ] **Step 1: Implement**: `calmClass` signature change and callers; `ArcBackdrop` passes `still={s?.raid.animations === false || lite}`; CSS rules.
- [ ] **Step 2: Verify** `pnpm typecheck`, `pnpm modules:build arc-raiders` succeed. With the fake game pipe (see demo-recordings setup) or the maps view, toggle Lite mode: the radar stops moving at once and the pages lose their entrance animations.
- [ ] **Step 3: Commit** `git commit -m "RaiderFlare 1.6.3: follows the hub's Lite mode (radar still, no animations, no blur)"`

### Task 7: Release

- [ ] **Step 1:** Bump Raidtech Edge Hub to 0.13.0 where the version is defined (`rg "0\.12\.11" apps packages`), update `docs/ROADMAP.md` (new lines under a v0.13 heading).
- [ ] **Step 2:** `pnpm typecheck && pnpm test` — PASS.
- [ ] **Step 3:** Commit `"Raidtech Edge Hub 0.13.0: Lite mode, and crash reasons in hub.log"`, push, build the exe and modules from a clean worktree, publish the hub release and the two Edges per the usual process, English release notes.
