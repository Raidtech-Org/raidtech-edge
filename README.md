<p align="center">
  <img src="docs/images/banner.svg" alt="Raidtech Edge: the free touch hub for the CORSAIR XENEON EDGE" width="100%">
</p>

<p align="center">
  <a href="https://github.com/raidoudou/raidtech-edge/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/raidoudou/raidtech-edge?style=flat-square&color=7c5cff&label=release"></a>
  <a href="https://github.com/raidoudou/raidtech-edge/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/raidoudou/raidtech-edge/total?style=flat-square&color=22d3ee"></a>
  <img alt="Windows 10/11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0b0d12?style=flat-square">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-22c55e?style=flat-square"></a>
</p>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

**Raidtech Edge** puts a touch interface on the **CORSAIR XENEON EDGE**, the 14.5" touchscreen: what is playing on
your PC, your apps, system stats, and the modules you add from the Store. Those modules are called Edges.
[EdgeCord](https://github.com/raidoudou/edgecord) brings Discord to the screen,
[RaiderFlare](https://github.com/raidoudou/raiderflare) follows your ARC Raiders raid,
[EdgeStart](https://github.com/raidoudou/edgestart) launches your PC games,
[CockpitSwap](https://github.com/raidoudou/cockpitswap) hands the screen to Spooner Systems for Star Citizen,
[DiverLink](https://github.com/raidoudou/diverlink) follows the Galactic War of Helldivers 2,
[EdgeFin](https://github.com/raidoudou/edgefin) plays your Jellyfin library,
[AppSwap](https://github.com/raidoudou/appswap) puts any window of your PC full screen there,
[Captuwured](https://github.com/raidoudou/captuwured-edge) saves clips and screenshots of your games, and you can
[write your own](docs/MODULES.md). Install only the ones you want.

A small Windows app, **Raidtech Edge Hub**, shows the interface on the Edge in its own window, so you don't need iCUE
(it can still run as an iCUE widget if you prefer). It is free and open source, with no account to create.

<p align="center">
  <img src="docs/images/raidtech-edge-demo.gif" alt="Raidtech Edge on the Xeneon Edge: the home screen; Media with synced lyrics, the queue, the volume mixer and the players; Apps rearranged by drag; System; the Edges app and the Store with its Styles tab; the dock rearranged; the control panel with a hub update and the language" width="100%">
</p>

<p align="center"><sub>Demo with made-up songs, lyrics, PC and update. <a href="docs/images/raidtech-edge-demo.mp4">Full-size video (2560 × 720)</a></sub></p>

> [!NOTE]
> Raidtech Edge is a work in progress: Home, Apps and System are previews and may change. The Edges in the Store are
> released, each with its own version and changelog.
> Feedback and bug reports are welcome in the [issues](https://github.com/raidoudou/raidtech-edge/issues).

> [!WARNING]
> PC freezes or crashes with the Edge? Run Raidtech Edge without iCUE and uninstall iCUE, as explained in
> [Choose how the Edge shows it](#choose-how-the-edge-shows-it).

## Quick start

1. Download [`RaidtechEdgeHub.exe`](https://github.com/raidoudou/raidtech-edge/releases/latest) and run it. It needs no
   administrator rights and nothing else to install.
2. The interface appears on the XENEON EDGE. Touch it. (iCUE installed? See [Choose how the Edge shows it](#choose-how-the-edge-shows-it).)
3. Optional: open the **Store** on the Edge to add Edges. For Discord, install EdgeCord, then follow the
   [Discord setup](docs/DISCORD.md) (5 minutes, once).

The interface is in English, and French is one tap away (see [Language](#language)).

## Features

### Built in

| Module | Status | What it does |
|---|---|---|
| **Media** | New | What plays on the PC (Spotify, YouTube Music, a browser tab, VLC…): artwork, play / pause, seek, shuffle / repeat, synced lyrics, volume mixer per app, queue and playlists for YouTube Music and Spotify ([players](docs/PLAYERS.md)) |
| **Home** | Preview | Clock, date, mini stats, now playing, shortcuts to the modules |
| **Apps** | Preview | Your apps on a grid, launched or brought to the front with one tap |
| **System** | Preview | CPU, RAM, computer name, uptime |
| **Store** | | Installs, updates and removes Edges (below) |

More are planned, such as temperatures and OBS: see the [roadmap](docs/ROADMAP.md). Each feature is a module that
plugs in without touching the rest, and you can [write your own](docs/MODULES.md) and publish it in the Store.

### Edges from the Store

Everything that is not built in comes from the Store, which installs modules from the
[module catalogue](https://github.com/raidoudou/raidtech-edge-modules), updates them and removes them. It checks each
file's SHA-256 before installing it. A removed module keeps its settings, so they are back if you reinstall it.

The Store has five tabs: **Discover** (the Edges), **Add-ons**, **Styles**, **Installed** and **Updates**. Each update shows its
patch notes: the **Updates** tab lists what every new version brings, an Edge's card shows them too, and once an update
is installed a **What's new** window sums it up.

Add-ons plug into an Edge and show up as a tab inside it, with no dock button of their own. The **Add-ons** tab lists
them with the Edge they need; they install once that Edge is there, and leave with it when it is uninstalled.

Styles change how something looks, never what it shows. For now they dress the **Edge Island** (the filter at the top
of the **Styles** tab; more to come). Install one, then tap **Activate**; tap **Active** to turn it off, or **Default**
to turn them all off. A style is only a stylesheet, nothing in it runs on the PC.

Styles add up: one **shape**, one **material** and one **effect** can be active at once (Notch + Liquid glass + Sound
aura, say), and any three go together: each kind draws on its own layer of the islands, the Notch's outline carries
the material, the effect plays on top, and an Edge's picture (EdgeStart's game art) melts into whichever is active.
Activating another of the same kind replaces the one you had, and the card says which; the rare style that cannot go with a
whole kind says so too. Four styles to start with:

| Style | Kind | Look |
| --- | --- | --- |
| **Notch** | Shape | The bar hangs from the top of the screen like a notch, in the material you wear |
| **Edge tint** | Material | Each island takes its Edge's colour: a halo behind its picture, a thin rim, its time bar |
| **Liquid glass** | Material | The bar turns into frosted glass with a highlight on its top edge; smoked glass in Lite mode |
| **Sound aura** | Effect | While someone speaks, an aura in the Edge's colour and a small equalizer |

<p align="center">
  <img src="docs/images/edge-island-styles.png" alt="The same three islands (a voice call, a raid, a game) in the default look, Notch, Edge tint, Liquid glass, Sound aura, and Notch + Liquid glass + Sound aura together" width="100%">
</p>

Their sources live in [`cosmetics/`](cosmetics).

Each Edge has its own page:

| Edge | For | What it does |
|---|---|---|
| [**EdgeCord**](https://github.com/raidoudou/edgecord) | Discord | Voice, favorite friends, channels, chat, DMs, soundboard and the Edge Island |
| [**RaiderFlare**](https://github.com/raidoudou/raiderflare) | ARC Raiders | In a raid: health, shield, stamina, ammo, quick keys and emotes. Between raids: map conditions with a reminder before your favorites |
| [**FlareSync**](https://github.com/raidoudou/raiderflare#add-on-flaresync) (add-on of RaiderFlare) | ArcTracker | Your ArcTracker account in a RaiderFlare tab: items still needed, quests, research, stash, recent raids |
| [**EdgeStart**](https://github.com/raidoudou/edgestart) | PC games | Your installed games (Steam, Epic, Battle.net, Riot, Ubisoft Connect, GOG, Rockstar, EA app, Xbox, Amazon Games, HoYoPlay, RSI Launcher, Roblox, Minecraft) with their covers and playtime, Play in one tap and a timer while you play, in six views (Featured, Full grid, Shelf, Carousel, List, Cartridges) |
| [**CockpitSwap**](https://github.com/raidoudou/cockpitswap) | Star Citizen | Hands the Xeneon over to Spooner Systems (the free Star Citizen cockpit dashboard you install yourself) and back: one tap starts it and makes room for its window (a floating one included), a swipe from the dock's edge brings Raidtech Edge back |
| [**DiverLink**](https://github.com/raidoudou/diverlink) | Helldivers 2 | The Galactic War at a glance: the Major Order and its objectives, the planets fought over with their progress, the dispatches from Super Earth |
| [**EdgeFin**](https://github.com/raidoudou/edgefin) | Jellyfin | Your Jellyfin library on the Xeneon: play a film or an episode there or on another screen, with the remote, tracks and skip buttons |
| [**MPV Shim**](https://github.com/raidoudou/edgefin#add-on-mpv-shim) (add-on of EdgeFin) | Jellyfin MPV Shim | Starts and drives Jellyfin MPV Shim on this PC: a remote pad, and speed, delays and chapters with a direct link to mpv |
| [**Captuwured**](https://github.com/raidoudou/captuwured-edge) | [Captuwured](https://github.com/raidoudou/captuwured) | Save a clip of what just happened or take a screenshot from the Xeneon, enlarged up to 4 times if you want (hotsampling), start and stop the recording, see your latest captures and open one on the PC |
| [**AppSwap**](https://github.com/raidoudou/appswap) | Any app | Any open window full screen on the Xeneon: tap it in the list or drag it there with the mouse. A swipe from the dock's edge brings Raidtech Edge back, and one tap puts the window exactly where it was |

Each Edge's page has its full feature list, screenshots and changelog. They are unofficial and not affiliated with
Discord, Embark Studios, ArcTracker, Cloud Imperium, Spooner Systems, Arrowhead Game Studios, Sony Interactive
Entertainment, the Jellyfin project, mpv or the game stores. EdgeCord talks to Discord only through its official local RPC,
with a Discord application you create yourself ([setup](docs/DISCORD.md)): it never reads your token and never runs
as a self-bot.

### Edge Islands

While another screen is shown, each Edge can keep what is going on in an **Edge Island**, a small black pill at the
top of the Xeneon (like a phone's dynamic island). The hub draws all of them the same way and never lets one cover a
button or text: it slides to a free spot, or shrinks away while there is none.

<p align="center">
  <img src="docs/images/edge-islands.png" alt="Edge Islands over the home screen: a voice call, a raid and a game side by side. Below, one at a time: an incoming call, a direct message, the raid, a favorite map condition about to start, the game and its timer, a defense starting" width="100%">
</p>

<p align="center"><sub>Made-up people, raid, game and war.</sub></p>

| Edge | Its island |
|---|---|
| EdgeCord | The voice call, an incoming call, DMs and mentions, someone joining or leaving, a favorite friend in voice |
| RaiderFlare | In a raid, shield, health, voice and ammo (an alert when you are downed); a reminder before a favorite map condition |
| FlareSync | A pop-up when a sync brings progress (quest, workshop, new raid) |
| EdgeStart | The game you are playing and its timer |
| DiverLink | A new Major Order, a defense starting, a planet liberated, held or lost |
| EdgeFin | What is playing, with pause and the skip button during an opening |
| Captuwured | A clip or a screenshot just saved, with its picture, or why one was not |

When several Edges have something to show, the most important goes first: an incoming call, then alerts, then what is
going on, then pop-ups. The others wait as small dots; tap one to bring it forward. Swipe an island away to hide it,
tap it to open its Edge.

The **Edge Islands** card of the control panel sets them for every Edge: islands on or off, animations, **Quiet while playing** (while
a game runs, only calls, alerts and the game's own islands show), one switch per Edge, and the recent pop-ups. Next to
other islands, each one goes compact (a face, a ring, a clock) so that up to three fit.

## How it works

<p align="center">
  <img src="docs/images/architecture.svg" alt="Architecture: the interface on the XENEON EDGE talks to Raidtech Edge Hub on the PC over a local WebSocket (localhost:47821). The hub opens the window on the Edge, runs the built-in modules (Media, Apps, System, Store, Interface, Update) and the Edges from the Store (EdgeCord, RaiderFlare, FlareSync, EdgeStart, CockpitSwap, DiverLink, EdgeFin and its add-on MPV Shim, AppSwap, Captuwured), and talks to Windows, Discord and games, and GitHub." width="100%">
</p>

- **The interface** (`apps/widget`) is a web page (Preact) that displays things and sends actions. The hub shows it on
  the Edge in its own borderless window (Microsoft WebView2, part of Windows 10/11), which never takes the focus from
  your game. iCUE can load the same page as a widget.
- **Raidtech Edge Hub** (`apps/hub`, "the hub") is the Windows app that does the work: one `.exe`, a tray icon, modules.
  It only listens on `localhost:47821`.
- **The protocol** (`packages/protocol`) defines the JSON messages they exchange.

More: [architecture](docs/ARCHITECTURE.md) · [writing a module](docs/MODULES.md) · [design](docs/DESIGN.md)

## Installation

You need Windows 10 or 11 and a CORSAIR XENEON EDGE; EdgeCord also needs the Discord desktop app.

### Choose how the Edge shows it

Both ways run Raidtech Edge Hub and show the same interface. The hub serves that interface, so both get every update;
the difference is what draws it on the Edge:

| | **A · The hub's window** (recommended) | **B · An iCUE widget** |
|---|---|---|
| Install | `RaidtechEdgeHub.exe` | `RaidtechEdgeHub.exe` + `raidtech-edge.icuewidget` |
| Draws the Edge | the hub, in its own window | iCUE 5.47+, next to your other iCUE widgets |
| iCUE | not needed: uninstall it | required |

> [!WARNING]
> PC freezes or crashes with the Edge? Use A and uninstall iCUE. Some users, on AMD Radeon PCs in particular, get full
> freezes, black screens or a graphics driver to reinstall while iCUE draws widgets on the Edge: iCUE's widget renderer
> crashes, then the graphics driver hangs. Quitting iCUE is not enough because it starts with Windows, so uninstall it
> (Windows Settings → Apps). The Edge's touchscreen keeps working without it.

- **A · Without iCUE**: [install the hub](#install-the-hub). The interface appears on the Edge by itself.
- **B · With iCUE**: [install the hub](#install-the-hub), download **`raidtech-edge.icuewidget`** from the same
  [release](https://github.com/raidoudou/raidtech-edge/releases/latest), then in iCUE: XENEON EDGE → Widgets → **+** →
  pick the file.

When iCUE is installed, the hub leaves the Edge to iCUE. The tray item **Show on the XENEON EDGE (without iCUE)**
switches between A and B at any time.

### Install the hub

Download **`RaidtechEdgeHub.exe`** from the [latest release](https://github.com/raidoudou/raidtech-edge/releases/latest)
and run it. It installs itself for your account (`%LOCALAPPDATA%\Programs\Raidtech Edge Hub`), adds itself to the Start
menu, starts with Windows and runs in the background.

- On the Edge, the interface fills the screen. Touching it never takes the focus from the game or app on your main
  screen. A text field (chat, app search) takes the keyboard while you type, then gives the focus back.
- The control panel opens when you tap the time at the bottom of the dock. It shows the hub status and updates, and
  holds the settings: language, [Lite mode](#lite-mode), **Keep the mouse off the Edge** (the cursor stops at the border of the Edge while touch
  still works; hub window only), **Start with Windows** and the [Edge Islands](#edge-islands).
- In the notification area, right-click the hub icon for apps, Discord settings, the settings folder, logs,
  **Show on the XENEON EDGE**, **Start with Windows**, **Language** and Quit. The dot turns green once the Edge is connected.

<details markdown="1">
<summary><b>Good to know</b></summary>

- Windows SmartScreen may ask for confirmation: the exe is not signed ("More info" → "Run anyway").
- If the hub crashes, it restarts by itself. Logs: `%APPDATA%\RaidtechEdge\hub.log`.
- Touches on the wrong screen? Windows Settings → Display → **Calibrate the screen for pen or touch input** → Setup, then
  tap the Edge.
- `RaidtechEdgeHub.exe --portable` runs it where it is, without installing anything.
- To remove it: Windows Settings → Apps → **Raidtech Edge Hub** → Uninstall (your settings are kept).

</details>

### Updates

On the Edge, tap the time at the bottom of the dock to open the control panel, then **Check for updates** → **Update**. The
hub downloads the new `RaidtechEdgeHub.exe` from the [releases](https://github.com/raidoudou/raidtech-edge/releases),
checks its SHA-256, installs it and restarts; the Edge reloads on the new interface. It also checks by itself at start
and every 6 hours: a ring around the dot means a new version is out. Running the new `.exe` by hand works too.

The iCUE widget is only a loader for the interface served by the hub, so it is updated along with the hub: re-import it
only when the release notes say so.

### Lite mode

If the Edge lags or freezes, tap the time at the bottom of the dock and turn on **Lite mode**. It is easier on the graphics
card: no blur, Media's blurred artwork goes, and animations that loop play once then stop. Loading indicators keep
moving, the Edge Islands appear without animation and Liquid glass turns into smoked glass. The Edges from the Store
follow it too. It is off by default and applies at once; turn it off to get everything back.

If the whole PC freezes, see [Choose how the Edge shows it](#choose-how-the-edge-shows-it) first.

### Language

English by default. To switch to French (or back): right-click the hub icon → **Language**, or tap the time at the
bottom of the dock on the Edge → **Language**. The choice applies at once everywhere and is saved in
`%APPDATA%\RaidtechEdge\settings.json`.

### Apps (launcher)

<details markdown="1">
<summary><b>Set up the Apps module</b></summary>

From the Edge, in **Apps**:

- **Add**: lists the apps of the PC's Start menu (Store apps included) with their icons; tap to add, tap again to remove.
- **Arrange** (or hold a tile): drag the tiles to reorder them, ★ for favorites (shown first), ✕ to remove.
- An app opened from the Edge comes to the front; if it is already open, its window is brought to the front instead of
  opening a second one.

Everything is saved in `%APPDATA%\RaidtechEdge\modules-data\launcher\launcher.json`, which can also be edited by hand
(the Edge updates by itself):

```json
{
  "items": [
    { "id": "discord", "label": "Discord", "target": "shell:AppsFolder\\com.squirrel.Discord.Discord", "favorite": true },
    { "id": "game", "label": "My game", "target": "D:\\Games\\Game\\game.exe", "args": ["-fullscreen"], "color": "#e11d48" }
  ]
}
```

`target` accepts an installed app (`shell:AppsFolder\<AppUserModelID>`, what the Edge adds), an `.exe`, a `.lnk`
shortcut, a folder, a file or a URI (`steam://…`, `ms-settings:`…). `%VAR%` variables are expanded. The icon comes from
`icon`, else from the target, the program the URI opens, or the Start menu app of the same name. `process` (e.g.
`"Discord"`) helps bring an already open app to the front.

</details>

## FAQ

**Do I need iCUE?**
No. The hub shows the interface in its own window and the Edge's touchscreen works without iCUE. You can still use it as
an iCUE widget ([choose](#choose-how-the-edge-shows-it)). Without iCUE you lose iCUE's own widgets and Edge settings.

**Do I need Discord?**
No. Discord only matters if you install EdgeCord. Media, Apps, System and the other Edges work without it.

**Can I control Discord from the CORSAIR XENEON EDGE?**
Yes, with EdgeCord from the Store: mute / deafen, join voice channels, read and send messages, play soundboard sounds
and answer calls from the touchscreen.

**My PC freezes or crashes since I have the Edge.**
Use the hub's window and uninstall iCUE ([why](#choose-how-the-edge-shows-it)). If it still happens without iCUE, open an
[issue](https://github.com/raidoudou/raidtech-edge/issues) with your graphics card and driver version.

**Does EdgeCord break Discord's terms of service?**
No. It only uses Discord's official local RPC, with a Discord application you create yourself. It never reads your
account token and never runs as a self-bot.

**Does it need a Stream Deck or iCUE's Discord widget?** No, it is independent.

**Is it free?** Yes. It is open source (MIT), with no account and no subscription.

**Is it finished?** Not yet: Home, Apps and System are still previews. The Edges in the Store are released, each with its
own version and changelog, and keep getting updates.

## Security

- The hub only listens on loopback (`127.0.0.1` / `::1`); WebSocket connections from websites are refused.
- The Edge can only launch the entries of your `launcher.json`, by id, and add Start menu apps listed by the hub itself:
  it never sends a path or a command.
- Updates come only from this repository's GitHub releases; their size and SHA-256 are checked.
- Third-party modules (`%APPDATA%\RaidtechEdge\modules\`) run with the hub's rights: only install code you trust.

## Development

Requires Node.js 24+ and pnpm; building the `.exe` (`pnpm hub:exe`, `node --build-sea`) needs Node.js 25.5+.

```powershell
pnpm install
pnpm hub      # runs the hub in this terminal (+ tray icon and Edge window; --no-tray to skip them)
pnpm dev      # rebuilds the interface on every save, the Edge reloads; preview: http://localhost:5173/widget/preview.html
pnpm test     # hub tests
pnpm typecheck
pnpm hub:exe  # builds apps/hub/dist/RaidtechEdgeHub.exe (hub + interface + installer, Node embedded)
pnpm package  # builds apps/widget/dist/raidtech-edge.icuewidget (needs npm install -g icuewidget-cli)
pnpm hub:bg   # runs the hub in the background, no console (logs: %APPDATA%\RaidtechEdge\hub.log)
pnpm docs:check  # each Edge's page, changelog, catalogue README and pictures follow modules/*/module.json (clones next to this repo)
```

The README demos, screenshots and banners are made with made-up content by `tools/demos` (see its
[README](tools/demos/README.md)).

- The interface (`app.js`, `app.css`) is served by the hub: rebuild it and every screen reloads by itself. Re-import the
  `.icuewidget` only when `apps/widget/static/` changes (manifest, permissions, iCUE settings).
- Texts are written in both languages where they are used: `tr("English", "Français")`
  (`apps/widget/src/i18n.ts`, `apps/hub/src/i18n.ts`).
- The notes of a release list the SHA-256 of both files under a `## Install / update` heading, placed before the French
  block: GitHub shows it, the control panel on the Xeneon leaves that section out.
- To publish a version, bump `VERSION` in `apps/hub/src/version.ts`, run `pnpm hub:exe` and `pnpm package`, then
  create a GitHub release tagged `vX.Y.Z` with `RaidtechEdgeHub.exe` and `raidtech-edge.icuewidget` attached (exact names).
- GitHub Actions ([build.yml](.github/workflows/build.yml)) types, tests and builds both files for every `v*` tag and for
  pull requests that touch the hub or the widget. They stay with the run for 14 days: it never creates or changes a
  release.

## License

[MIT](LICENSE). Independent project, not affiliated with CORSAIR, Elgato or Discord.
