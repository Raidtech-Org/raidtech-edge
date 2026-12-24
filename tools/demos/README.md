# Demos, screenshots and banners

Every picture on the README pages is made here, from made-up content only: fake music, people, games, accounts
and raids. Never record the real Discord, game, library, music or ArcTracker account.

## When to redo what

A change that alters what a picture shows redoes that picture in the same release (see `CLAUDE.md`).

| What changed | Redo | Where it goes |
| --- | --- | --- |
| Home, dock, Media, Apps, System, Edges page, Store, control panel, hub update | `all` demo | `docs/images/raidtech-edge-demo.*` |
| An Edge's island, the islands' look, a style in `cosmetics/`, the home screen | island pictures (`tools/island-lab`: `build.mjs`, then `readme.mjs`) | `docs/images/edge-islands.png`, `edge-island-styles.png` |
| Home screen look, dock icons, the Edges on the home screen | main banner | `docs/images/banner.svg` |
| EdgeCord's view or its island | `edgecord` demo | `edgecord/assets/edgecord-demo.*` |
| RaiderFlare's raid page, map conditions or island | `raiderflare` demo, RaiderFlare stills, banner | `raiderflare/assets/` |
| FlareSync's pages | `flaresync` demo, FlareSync stills | `raiderflare/assets/` |
| EdgeStart's views, sheet, settings or island | `edgestart` demo and stills, banner | `edgeplay/assets/` |
| CockpitSwap's view, or the aside strip | `cockpitswap` demo and stills, banner | `cockpitswap/assets/` |
| AppSwap's view, the aside strip or the drop zone | `appswap` demo and stills, banner | `appswap/assets/` |
| DiverLink's view or island | `diverlink` demo and stills, banner | `diverlink/assets/` |
| EdgeFin's or MPV Shim's view, or the island | `edgefin` demo and stills, banner | `edgefin/assets/` |
| Captuwured's view or island | `captuwured` demo and stills (`ready`, `capture`, `app-0.1.3`, `closed`; open a capture once first, so the pictures are loaded), banner | `captuwured-edge/assets/` |

A text the picture shows (a title, a label) counts too. Then reread the README caption and `alt` of each picture
redone: they say what the demo shows.

## Steps

```powershell
.\tools\demos\setup.ps1                 # clean worktree of HEAD in .demo\wt, built, and the demo homes
```

Commit first: the worktree is made from a commit (`-Ref`), not from the checkout's unsaved changes. `-Here` skips the
worktree and runs this checkout as it is: only when it is clean and no other session is editing it.

| Demo | Hub | Record | Encode |
| --- | --- | --- | --- |
| Main (stock features) | `hub.ps1 main` | `node tools\demos\record.mjs all` | `encode.ps1 all` |
| EdgeCord | `hub.ps1 edges` (no game: its island would show) | `node tools\demos\record.mjs edgecord` | `encode.ps1 edgecord` |
| RaiderFlare | `hub.ps1 edges -Game` (fresh game each take) | `node tools\demos\record.mjs raiderflare` | `encode.ps1 raiderflare` |
| FlareSync | `hub.ps1 flare` | `node tools\demos\record.mjs flaresync` | `encode.ps1 flaresync` |
| EdgeStart | `hub.ps1 start` | `node tools\demos\edgestart\record.mjs demo` | `encode.ps1 edgestart` |
| CockpitSwap | `hub.ps1 swap` | `node tools\demos\record.mjs cockpitswap` | `encode.ps1 cockpitswap` |
| DiverLink | `hub.ps1 diver` | `node tools\demos\record.mjs diverlink` | `encode.ps1 diverlink` |
| EdgeFin | `hub.ps1 fin` (also starts the fake Jellyfin server) | `node tools\demos\record.mjs edgefin` | `encode.ps1 edgefin` |
| Captuwured | `hub.ps1 capture` | `node tools\demos\record.mjs captuwured` | `encode.ps1 captuwured` |
| AppSwap | `hub.ps1 window` | `node tools\demos\record.mjs appswap` | `encode.ps1 appswap` |

Stills: `hub.ps1 flare -Game` then `stills.ps1` (RaiderFlare and FlareSync); `hub.ps1 start` then
`node tools\demos\edgestart\record.mjs shots` (EdgeStart); `hub.ps1 swap` then, for each of `ready`, `running`,
`missing` and `floating`, `$env:STATE='<state>'; $env:OUT='cockpitswap\<state>.png'; node tools\demos\record.mjs cockpitswap shot`
(CockpitSwap; make `.demo\out\cockpitswap` first). The other Edges' stills come from the `page` scenario, several in one
run: `PAGE` is the dock label, `PROBE` the steps with `|` between them (a selector to tap, `>dir/name.png` a picture
taken now, `@<edge id>/<step>` a step of its fake hub part):

```powershell
$env:PAGE='DiverLink'; $env:PROBE='>diverlink/war.png|.dl-tabs button::Dispatches|>diverlink/dispatches.png|.dl-icon-btn[aria-label="Settings"]|>diverlink/settings.png'
node tools\demos\record.mjs page shot
```

Another session recording at the same time? Two takes on the same ports break each other: set `$env:DEMO_PORT` (hub, 47830
by default) and `$env:DEMO_CDP_PORT` (browser, 9333 by default) to free ports before `hub.ps1` and `record.mjs`.

A second `all` take needs a fresh home (`setup.ps1 -Homes main`): the first one leaves its favorites and dock order in
it. The Store it shows is the live catalogue, which GitHub serves up to five minutes late after a merge.

Check each take on its contact sheet (`.demo\out\sheet-<name>.png`) before copying, then:

```powershell
.\tools\demos\copy-to-repos.ps1         # .demo\out -> this repo and the Edge pages next to it
.\tools\demos\banners.ps1               # renders the banners to .demo\out\banner-*.png to check an edit
.\tools\demos\hub.ps1 -Stop             # stops the demo hub and the fake game
git worktree remove --force .demo\wt
```

## How it works

- **Demo hub**: the real hub from `.demo\wt` on port 47830 (`RAIDTECH_HUB_PORT`) with its own home
  (`RAIDTECH_EDGE_HOME`), `--no-tray`, and `edgeScreen: false` so it never opens a window on the real Xeneon.
- **Fakes** (`fakes/`): a `modules/<id>/index.js` in a home replaces a built-in module (`media`: made-up tracks,
  covers, lyrics, queue, mixer; `system`: the PC XENEON-RIG). EdgeCord gets a scripted `hub.js` (call, chat, DMs;
  `/m/discord/demo/<step>`). CockpitSwap gets made-up states (`/m/cockpitswap/demo/<state>`) and a `swap` that moves
  no window (`floating` is the refusal of a hub older than 0.16.33); its demo draws a plain stand-in for the other app's window, never Spooner Systems' real look. AppSwap gets made-up apps and
  states (`/m/appswap/demo/<list|placed|limited|empty|icue|dropped|under>`): it never lists or moves the PC's windows, and its demo draws the made-up app and the hub's drop zone. DiverLink gets a made-up war
  (`/m/helldivers/demo/<order|defense|held|lost|liberated>`), Captuwured made-up captures with EdgeStart's art
  (`/m/captuwured/demo/<step>`). FlareSync keeps its real hub as `hub-real.js` behind a fake fetch for the account
  "Voyager" (public data stays live). EdgeStart's real hub code is bundled with 16 made-up games and art drawn by
  `edgestart/gen-art.mjs` (`edgestart/build-demo.mjs`).
- **Fake Jellyfin server** (`fakes/jellyfin-server.mjs`): made-up films, series, albums and players for EdgeFin, and a
  made-up MPV Shim folder for its add-on. Used by their tests, by the `edgefin` demo (`hub.ps1 fin`), and by hand with `jellyfin-fake` then `hub-dev-jellyfin`
  in `.claude/launch.json` (which also draws a 3 min film with ffmpeg, for EdgeFin's own player); `/demo/<step>` drives it (`approve`, `play`, `stop`, `players`, `down`, `revoke`, `quick`).
- **Fake game** (`fakegame.mjs`): ARC Raiders' pipe at `\\.\pipe\arc-raiders-demo` (`RAIDTECH_ARC_PIPE`), scripted
  moments over `http://localhost:47841/<fire|hit|reload|heal|...>`.
- **Record** (`record.mjs`): headless Edge over the DevTools protocol on port 9333, screencast frames, tap and finger
  marks; `all` also injects `fake-update.js` (a hub update answered in the page). Selectors are `css::text`: the first
  visible element matching `css` whose text has `text` (islands: `.hisl::<label>`). Env: `SIZE=WxH`, `OUT`, `PAGE`
  (dock label), `PROBE` (steps, see Stills) for `page shot`.
- **Encode**: ffmpeg (`FFMPEG`, else on the PATH, else ShareX's): MP4 2560x720 at 30 fps, GIF 1280 wide at 15 fps.
- **Banners**: hand-drawn SVGs, 1200x320, the Xeneon drawn from a real screenshot of the current UI.
