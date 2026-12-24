# Edge Island lab

Every state the Edge Islands can show, drawn by the real code: the interface (shell, dock, views, `islands/Host.tsx`,
`islands.css`), the real Edges (EdgeCord, RaiderFlare, its add-on FlareSync, EdgeStart, DiverLink, EdgeFin, Captuwured) and the real styles
(`cosmetics/*/skin.css`). Only the hub is made up: `fakeHub.ts` takes the place of `apps/widget/src/hub.ts` and answers
from a scenario, with made-up people, messages, raids, a game and a war that do not exist.

Use it for any inspection of the islands (see "Inspections cover every case" in `CLAUDE.md`), and to compare before and
after a change.

```powershell
node tools/island-lab/build.mjs
```

```powershell
node tools/island-lab/serve.mjs
```

Then open http://localhost:5190/ (or `preview_start` with `island-lab` from `.claude/launch.json`).

| Page | What it is |
| --- | --- |
| `index.html` | The interactive lab: the screen at the Xeneon Edge's size (2560 × 720 or 720 × 2560), scaled to fit, and a control for every input. Changes go in live, so the islands morph as they do on the Edge. "Load a case" picks any case of the contact sheet. The scenario stays in the URL |
| `sheet.html` | The contact sheet: every case side by side at 60 %, cropped to the islands. Most cases are the islands alone (`screen.html?strip`); the "In context" group is the whole screen. A caption opens the case in the lab; its Reset button starts that case again from scratch (its entry, morphs and pop-ups play again) |
| `sheet.png` | The contact sheet as a picture (`build.mjs --shot`, headless Microsoft Edge), to keep a before and an after |
| `screen.html` | One screen, its scenario in the hash. With `?strip`, the islands alone: the same probes, host, Edges and screen size as the interface, without the dock and the views |

The two island pictures of the main README come from here too: after `build.mjs`, `node tools/island-lab/readme.mjs`
redraws `docs/images/edge-islands.png` and `edge-island-styles.png` (cases at the top of the script).

## What the scenario covers

`scenario.ts` lists the inputs and the cases of the contact sheet (178 today). A case marked `context` is drawn on the whole screen: the view under the islands (it moves or hides them), the upright Home, a see-through material over a picture. Every other case is the islands alone, so the sheet stays light and its picture sharp.

- **EdgeCord**: a call (1 to 8 people, who speaks, someone hidden behind "+N", pictures or initials, muted, deafened),
  an incoming call, a DM or a mention (1 to 3 waiting, long text), someone joining or leaving, a favorite
  friend in voice or a favorite channel someone opens (Join), each in streamer mode too.
- **RaiderFlare**: the raid (health, shield, magazine full, low or empty, voice open, downed), a favorite condition
  before and after it starts, with or without its art.
- **FlareSync**: its four pop-ups.
- **EdgeStart**: a game with or without a cover and art, a long name.
- **DiverLink**: its five pop-ups (new Major Order, defense, planet held, lost, liberated), a long planet name, in French,
  next to other islands, muted, and its view on screen (landscape and upright) with a made-up war.
- **EdgeFin**: a film, an episode in its opening (skip), paused, music, with or without pictures, a long name, slim (the
  ring of the time, or the skip button), played on the Xeneon itself (a film waits, without button; music goes on), muted, and its view on screen (landscape and upright). Its add-on MPV Shim has
  no island.
- **Captuwured**: a clip or a screenshot saved, or why one was not, with a short or a long text.
- **Settings**: islands on or off, animations, Lite mode, quiet while playing, each Edge muted, the view on screen
  (its own island hides), the orientation, the language.
- **Any Edge** (`testEdge.tsx`): a made-up third-party "Test Edge" whose island is built from controls, so every
  `IslandSpec` field, leading kind (faces, square, round, poster, ring, icon, coloured icon, meters), tone, priority,
  button kind (pressed, danger, decline + answer pulsing, hold, three) and slim view is tried, not only those the Store
  Edges happen to use. And an "Old-style Edge" that only gives `Island` (its own pill, for hubs before 0.16), shown
  after the bar. Both are loaded only in the scenarios that turn them on.
- **Styles**: read from `cosmetics/*/manifest.json` at build time: a control per slot, every set that can be worn
  together (one per slot, `conflicts` respected), in Lite mode too, and each style alone on the busiest islands.

Not reachable since hub 0.16.6, so not in the lab: islands at the bottom, `avoid` other than "move", `max` other than 3
(the settings force them).

## Keeping it current

The lab is reused for every inspection of the islands, never rebuilt. It is kept up to date in the same commit as the
change that needs it:

| Change | What to update in the lab |
| --- | --- |
| A new island style in `cosmetics/` | Nothing: `build.mjs` reads the manifests (controls, combinations, single-island cases) |
| A field, leading kind, tone, priority or button option added to `IslandSpec` (`modules/types.ts`) | `testEdge.tsx` (draw it), `TestEdge` and a case in `scenario.ts`, a control in `lab.tsx`, a line in `covers.json` |
| A key added to `IslandSettings` (`packages/protocol`) | `Scenario.islands`, `uiSettings()` in `screen.tsx`, a control, a case, `covers.json` |
| A new Edge or add-on with an island in `modules/` | Import its `view.ts` in `screen.tsx`, answer its hub requests in the fake hub, its states in `scenario.ts` (cases) and `lab.tsx` (controls), its package in `packages()` |
| A new state of an existing Edge's island | Its control and a case |
| A new view or setting that hides or moves the islands | A control, and a case under "In context" (a view) or "Settings" (a setting) |

`check.mjs` (run by `pnpm docs:check`) fails when the contract has an input `covers.json` does not list, when an Edge
of `modules/` gives an island the screen does not load, or when a style lacks a file the lab loads. It cannot see a new
state of an Edge: add that case by hand.

After a change to the islands, rebuild with `--shot` and keep `dist/sheet.png` from before to compare.

## How it works

- `build.mjs` bundles `screen.tsx` with esbuild like `apps/widget/build.mjs`, swapping `hub.ts` for `fakeHub.ts`, and
  copies the styles, the Edges' icons and RaiderFlare's condition art next to it.
- `screen.tsx` starts the interface as `main.tsx` does, then imports each Edge's `view.ts` (they register through
  `window.RaidtechEdge` as an installed Edge would), waits for their stores to listen, and pushes the scenario as hub
  events: a join is the call without, then with, the newcomer; a low magazine is a magazine emptied round by round.
- `screen.html` gives each screen its own storage (the contact sheet runs many on one origin) and, with "Pop-ups
  stay", stops the 6 s of a pop-up, the 5 s of a capture and the 3.5 s of a join or leave from running out.
- `window.__labHub.log` in a screen lists what was asked and pushed, to debug a scenario.
