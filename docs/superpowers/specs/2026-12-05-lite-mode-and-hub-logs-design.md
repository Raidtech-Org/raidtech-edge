# Lite mode and hub logs — design

Date: 2026-12-05. Status: approved.

## Why

- **Lite mode.** The December freezes were an AMD driver hang tied to iCUE's QmlRenderer, which hosts the widget. The widget is heavy on the GPU (70 px blur behind the Media artwork, `backdrop-filter` in Media, Edges and RaiderFlare, infinite animations, RaiderFlare's animated radar). The user wants a switch to lighten it, **off by default**.
- **Hub logs.** When the hub crashes, its cause never reaches `hub.log`, and the log is wiped when it grows. The next crash should be diagnosable.

## Goals

1. A global "Lite mode" setting, off by default, that drops blurs and looping animations everywhere, the installed Edges included.
2. A hub crash always leaves its reason in the log; the log keeps its history across rotation.

## Non-goals

- No change to the default look (lite stays off unless the user turns it on).
- No CI, release script or test work on the widget (separate topic).
- No async logger.

## Anti-goals

- Removing `repaint-nudge` (`apps/widget/src/styles.css`): it is deliberate, iCUE does not paint pushed updates without it. It stays in lite mode.
- Logging expected situations (Discord not running yet, no player open) as warnings: the log must stay readable.

## Approaches considered

- **A root CSS class (picked).** The setting lives in the hub; the widget puts `lite` on the page root; one stylesheet section turns off blurs and looping animations; Edges match `.lite` in their own CSS. No new API for Edges.
- **A flag in the Edge API.** Each Edge reads a value from `window.RaidtechEdge` and handles it in code. More work in every Edge for the same result.

## Design

### Lite mode
- Hub: new `lite: boolean` in `UiSettings` (next to `blockMouse` and `dock`), saved with `getSetting`/`setSetting`, default `false`, pushed to every widget on change. Protocol type updated.
- Widget: a switch in the control panel ("Lite mode" / "Mode léger", hint: lighter on the GPU, if the Xeneon lags or freezes). When on, `document.documentElement.classList` gets `lite`.
- CSS under `.lite`: no `filter: blur`, no `backdrop-filter` (replaced by an opaque or semi-opaque plain background so text stays readable), `animation: none` on looping animations; entrance transitions may stay or go (builder's call, keep it simple). `repaint-nudge` excluded.
- EdgeCord: `.lite` behaves like its "calm" class (animations off) in the view and the island.
- RaiderFlare: `.lite` behaves like `ar-calm`, and the radar backdrop is drawn still (no `requestAnimationFrame` loop). The RadarBackdrop reads the root class (and watches it with a `MutationObserver`, or reads it from the shared settings if simpler).
- Each Edge's own Animations setting is unchanged and still works when lite is off.

### Hub logs
- Worker process: `process.on("uncaughtException")` logs the error with its stack then exits with code 1 (the supervisor restarts it as today); `process.on("unhandledRejection")` logs it and keeps running.
- Supervisor: spawn the worker with stderr piped (stdout may stay ignored) and copy its lines to `hub.log` under the `worker` scope, so even a native crash leaves a trace.
- Rotation: over 1 MB, `hub.log` is renamed `hub.old.log` (replacing the previous one) instead of being truncated. The size is checked at start and again while running (e.g. every N writes or every few minutes).
- Writes stay synchronous (`appendFileSync`): the last line is written before a crash; volume is low.
- Silent `.catch(() => {})` in `apps/hub/src/modules/discord/index.ts`, the launcher and `spotify.ts`: log at `warn` where it marks a real failure; leave expected cases silent.
- Tests: rotation (rename, size check while running) in `apps/hub/test`.

## Releases

Hub (minor version bump: new setting), EdgeCord and RaiderFlare (patch: follow `.lite`). Release notes in English.

## Left to the builder

- Exact list of looping animations and blur rules to override (grep `infinite`, `blur(`, `backdrop-filter` in widget and Edge CSS).
- How often the log size is rechecked.
- Which silent catches count as real failures.
