# Edge Island lab

Every state the Edge Islands can show, drawn by the real code: the interface (shell, dock, views, `islands/Host.tsx`,
`islands.css`), the real Edges (EdgeCord, RaiderFlare, its add-on FlareSync, EdgeStart) and the real styles
(`cosmetics/*/skin.css`). Only the hub is made up: `fakeHub.ts` takes the place of `apps/widget/src/hub.ts` and answers
from a scenario, with made-up people, messages, raids and a game that does not exist.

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
| `sheet.html` | The contact sheet: every case side by side, each a real screen at 60 %, cropped around the islands wherever they slid. A caption opens the case in the lab |
| `sheet.png` | The contact sheet as a picture (`build.mjs --shot`, headless Microsoft Edge), to keep a before and an after |
| `screen.html` | One screen, its scenario in the hash |

## What the scenario covers

`scenario.ts` lists the inputs and the cases of the contact sheet. Add a case there when an Edge, a state or a setting
is added.

- **EdgeCord**: a call (1 to 8 people, who speaks, someone hidden behind "+N", pictures or initials, muted, deafened),
  an incoming call, a DM or a mention (1 to 3 waiting, long text, streamer mode), someone joining or leaving.
- **RaiderFlare**: the raid (health, shield, magazine full, low or empty, voice open, downed), a favorite condition
  before and after it starts, with or without its art.
- **FlareSync**: its four pop-ups.
- **EdgeStart**: a game with or without a cover and art, a long name.
- **Settings**: islands on or off, animations, Lite mode, quiet while playing, each Edge muted, the view on screen
  (its own island hides), the orientation, the language.
- **Styles**: every shape × material × effect worn together (12 looks), in Lite mode too.

Not reachable since hub 0.16.6, so not in the lab: islands at the bottom, `avoid` other than "move" (the settings
force them). Old-style islands (an Edge giving only `Island`) are gone from every Edge in this repository.

## How it works

- `build.mjs` bundles `screen.tsx` with esbuild like `apps/widget/build.mjs`, swapping `hub.ts` for `fakeHub.ts`, and
  copies the styles, the Edges' icons and RaiderFlare's condition art next to it.
- `screen.tsx` starts the interface as `main.tsx` does, then imports each Edge's `view.ts` (they register through
  `window.RaidtechEdge` as an installed Edge would), waits for their stores to listen, and pushes the scenario as hub
  events: a join is the call without, then with, the newcomer; a low magazine is a magazine emptied round by round.
- `screen.html` gives each screen its own storage (the contact sheet runs many on one origin) and, with "Pop-ups
  stay", stops the 6 s of a pop-up and the 3.5 s of a join or leave from running out.
- `window.__labHub.log` in a screen lists what was asked and pushed, to debug a scenario.
