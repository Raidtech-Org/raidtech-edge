# Raidtech Edge — Discord control panel and touch hub for the CORSAIR XENEON EDGE

> ⚠️ **Work in progress.** Raidtech Edge is still being developed and is **not finished**.
> For now, **only the Discord module is functional**; the other modules (Home, Apps, System) are early previews
> and may change or not work as expected. Feedback and bug reports are welcome in the
> [issues](https://github.com/raidoudou/raidtech-edge/issues).

**Raidtech Edge** is a **free and open-source touch interface** for the **CORSAIR XENEON EDGE** 14.5" touchscreen. It turns
the Edge into a **Discord control panel** — voice channel, who is speaking, mute / deafen, channels, chat, direct
messages, soundboard, notifications — controlled by touch, like a Stream Deck for Discord. A small Windows app,
**Raidtech Edge Hub**, shows it on the Edge in its own window (**iCUE is not needed**) and does the work (talk to the
Discord app, launch programs, read the system). It can also run as an iCUE widget.

Everything is **modular**: each feature is a module you add without touching the rest.

The interface is in **English** by default; **French** is available as an option (see [Language](#language)).

> Independent project, not affiliated with CORSAIR, Elgato or Discord.

## Features (Discord module)

- **Voice**: current voice channel, who is speaking, mute / deafen (hold Mic to talk), hang up, per-person volume, "mute for me"
- **Channels**: favorite and recent voice channels, every server and its channels with who is inside, join with one tap
- **Chat**: voice channel chat or any text channel, images, GIFs, replies, reactions, send messages and quick replies
- **Direct messages** and group DMs, **incoming call** banner (answer / decline), mention and DM **notifications** (cleared once read on the Edge)
- **Edge Island** (see below): your call, incoming calls and messages in a small animated pill while another module is on screen
- **Soundboard**, camera, screen share, microphone / output device, noise suppression, echo cancellation
- **Streamer mode** (blurs messages and names), themes, adjustable interface size for the touchscreen
- Works through Discord's official local RPC with your own Discord application: no token grabbing, no self-bot ([setup](docs/DISCORD.md))

### Edge Island

While you are on another module (Home, Media, Apps…), Discord lives in a small black pill at the top of the screen,
in the spirit of a phone's dynamic island:

| When | The island shows |
|---|---|
| In a voice channel | The faces of the people in the call (no names, 5 then "+N"), a green ring that ripples around whoever speaks, a mic key and hang up (hold) |
| A call comes in | The caller's face, a ringing phone, Answer / Decline, with a green light running around the edge |
| A DM or a mention arrives | The sender, the start of the message and how many arrived, for a few seconds (a bar shows the time left); tap it to read the conversation |
| Someone joins or leaves | The island grows for a moment with their face: "joined" with a green shock wave, "left" fading to grey |

It drops in from the top edge, morphs like a liquid drop from one state to the other, and slips back under the edge when
there is nothing left to show. Tap the faces to open the Discord module. The **Animations** switch in the Discord module's
settings also turns the island's motion off; streamer mode blurs its messages.

## How it works

```
┌──────────── XENEON EDGE ───────────────────┐        ┌──────────── PC ────────────┐
│  Hub window (WebView2) or iCUE widget      │        │  Raidtech Edge Hub         │
│  ┌──────┐ ┌──────────────────────────────┐ │  WS    │  ┌──────────────────────┐  │
│  │ Dock │ │ Active module view           │◄├────────┤► │ Modules: launcher,   │  │
│  └──────┘ └──────────────────────────────┘ │ :47821 │  │ system, discord…     │  │
└────────────────────────────────────────────┘        │  └──────────────────────┘  │
                                                      └────────────────────────────┘
```

- The **interface** (`apps/widget`) is a web page (Preact). It displays things and sends actions. The hub shows it on
  the Edge in its own borderless window (Microsoft WebView2, already part of Windows 10/11), which never takes the focus
  from your game; it can also be loaded by iCUE as a widget.
- **Raidtech Edge Hub** (`apps/hub`, the PC app, called "the hub" in the docs) only listens on `localhost:47821` (WebSocket + HTTP for icons and the UI).
- The **protocol** (`packages/protocol`) defines the messages they exchange.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Writing a module: [docs/MODULES.md](docs/MODULES.md) · Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md)

## Modules

| Module | Status | What it does |
|---|---|---|
| Discord | ✅ Functional | Voice channel, who is speaking, mute / deafen, channels, chat, DMs, soundboard, notifications… ([setup](docs/DISCORD.md)) |
| Media | 🧪 New | What plays on the PC (music or video: Spotify, YouTube Music, a browser tab, VLC… any app in Windows' media overlay): full-size artwork (from the player, else a [Deezer](https://www.deezer.com) search), play / pause, next, seek, shuffle / repeat, synced lyrics ([lrclib.net](https://lrclib.net), only when you open them), volume mixer per app. YouTube Music and Spotify can be linked: the volume bar controls the player itself, the queue shows what comes next (play / remove a track in YouTube Music, Spotify playlists). YouTube Music's "Precise volume" and "Exponential volume" plugins break the volume set from the Edge: an orange dot on the volume bar asks to turn them off. [docs/PLAYERS.md](docs/PLAYERS.md) |
| Home | 🚧 Preview | Clock, date, mini stats, now playing, shortcuts to the modules |
| Apps | 🚧 Preview | Grid of apps to launch with one tap (Windows icons extracted automatically) |
| System | 🚧 Preview | CPU, RAM, computer name, uptime |

More modules are planned (temperatures, OBS…): see the [roadmap](docs/ROADMAP.md).

## Installation

Requirements: Windows 10/11, a CORSAIR XENEON EDGE, and the Discord desktop app for the Discord module.

### Choose how the Edge shows it

Both ways use **Raidtech Edge Hub** (`RaidtechEdgeHub.exe`, step 1 below) and the same interface, and both get every
update (the interface is served by the hub, see [Updates](#updates)). Only what draws it on the Edge differs:

| | **A. Hub window, without iCUE** (recommended) | **B. iCUE widget** |
|---|---|---|
| What you install | `RaidtechEdgeHub.exe` only | `RaidtechEdgeHub.exe` + `raidtech-edge.icuewidget` in iCUE 5.47+ |
| What draws the Edge | the hub's own window (Microsoft WebView2) | iCUE, next to your other iCUE widgets |
| iCUE | not needed: **uninstall it** | required |

> ⚠️ **PC freezes or crashes with the Edge?** Use **A** and **uninstall iCUE**. Some users (on AMD Radeon PCs in
> particular) get full PC freezes, black screens or a graphics driver that has to be reinstalled while iCUE draws widgets on
> the Edge. iCUE's widget renderer crashes, then the graphics driver hangs. Quitting iCUE is not enough when it starts with
> Windows: uninstall it (Windows Settings → Apps). The Edge's touchscreen keeps working without it.

**A. Without iCUE**: install the hub (step 1). The interface appears on the Edge by itself.

**B. With iCUE**: install the hub (step 1), download **`raidtech-edge.icuewidget`** from the same
[release](https://github.com/raidoudou/raidtech-edge/releases/latest), then in iCUE, XENEON EDGE Widgets section → **+** →
pick the file. When iCUE is installed, the hub leaves the Edge to iCUE; the tray item **Show on the XENEON EDGE (without
iCUE)** switches between A and B at any time.

### Install the hub

1. Download **`RaidtechEdgeHub.exe`** from the [latest release](https://github.com/raidoudou/raidtech-edge/releases/latest) and run it (nothing else to install: no Node.js, no administrator rights).
   It installs itself for your account in `%LOCALAPPDATA%\Programs\Raidtech Edge Hub`, adds itself to the Start menu,
   **starts with Windows**, then runs in the background. To update by hand, just run the new `.exe`.
   To remove it: Windows Settings → Apps → **Raidtech Edge Hub** → Uninstall (your settings are kept).
   - If it crashes, it restarts by itself (logs: `%APPDATA%\RaidtechEdge\hub.log`).
   - The exe is not signed: Windows SmartScreen may ask for confirmation ("More info" → "Run anyway").
   - `RaidtechEdgeHub.exe --portable` runs it where it is, without installing anything.
2. Without iCUE (A), the interface appears on the XENEON EDGE by itself, in full screen. Touching it never takes the focus
   from the game or app on your main screen; only a text field (chat, app search) takes the keyboard while you type, then
   gives the focus back. With iCUE (B), import the widget as described above.
3. An icon appears in the notification area. Right-click: edit apps, Discord settings, open the settings folder,
   view logs, **Show on the XENEON EDGE (without iCUE)**, **Start with Windows**, **Language**, quit. The dot turns green
   once the interface is connected.

Touch works without iCUE: the Edge's touchscreen is a standard Windows touchscreen. If touches land on the wrong
screen, Windows Settings → Display → **Calibrate the screen for pen or touch input** → Setup, and tap the Edge.

Build from source: `pnpm install`, then `pnpm hub:exe` → `apps/hub/dist/RaidtechEdgeHub.exe` (Node.js 25.5+ needed to
build; it is embedded in the exe) and `pnpm package` → `apps/widget/dist/raidtech-edge.icuewidget`.

### Language

English by default. To switch to French (or back), either:

- right-click the hub icon → **Language** → **Français**, or
- on the Edge, tap the time at the bottom of the dock → **Language**.

The choice is saved by the hub (`%APPDATA%\RaidtechEdge\settings.json`, `"language": "en"` or `"fr"`) and applies at once to
the tray menu, the hub's messages and every connected widget.

### Updates

The interface (`app.js`, `app.css`) is served by the hub, both to its own window and to the iCUE widget (only a
**loader**). To update the screen, just rebuild (`pnpm build`, or `pnpm dev` which rebuilds on every save): the hub notices and the Edge reloads by
itself. Re-import the `.icuewidget` only when `apps/widget/static/` changes (manifest, permissions, iCUE settings).

**Update Raidtech Edge Hub from the Edge**: the time is shown at the bottom of the dock, next to the hub status dot. Tap them
to open the hub panel (version, connection, language). "Check for updates" asks for the latest
[GitHub release](https://github.com/raidoudou/raidtech-edge/releases); if there is a newer one, "Update" downloads
`RaidtechEdgeHub.exe`, checks its SHA-256, installs it and restarts the hub, then the Edge reloads on the new interface.
The hub also checks by itself (at start, then every 6 h): a ring around the dot means a new version is available.
This works with the installed copy; in dev mode (`pnpm hub`) or `--portable`, it can only check.

Publishing a version: bump `VERSION` in `apps/hub/src/version.ts`, run `pnpm hub:exe` and `pnpm package`, then create a
GitHub release tagged `vX.Y.Z` with `apps/hub/dist/RaidtechEdgeHub.exe` and `apps/widget/dist/raidtech-edge.icuewidget`
attached (exact file names).

### Launcher setup

From the Edge, in **Apps**:

- **Add**: lists the apps of the PC's Start menu (Store apps included) with their icons; tap to add, tap again to remove.
- **Arrange** (or hold a tile): drag the tiles to reorder them, ★ to put an app in the favorites (shown first), ✕ to remove it.
- An app opened from the Edge comes to the front of the PC; if it is already open, its window is just brought to the
  front (restored if minimized) instead of being opened a second time.

Everything is saved in `%APPDATA%\RaidtechEdge\modules-data\launcher\launcher.json`, which can also be edited by hand
(the widget updates by itself):

```json
{
  "items": [
    { "id": "discord", "label": "Discord", "target": "shell:AppsFolder\\com.squirrel.Discord.Discord", "favorite": true },
    { "id": "game", "label": "My game", "target": "D:\\Games\\Game\\game.exe", "args": ["-fullscreen"], "color": "#e11d48" }
  ]
}
```

`target` accepts an installed app (`shell:AppsFolder\<AppUserModelID>`, what the Edge adds), an `.exe`, a `.lnk` shortcut,
a folder, a file or a URI (`steam://…`, `ms-settings:`…). `%VAR%` variables are expanded. The icon comes from `icon`, else
from the target, the program the URI opens, or the Start menu app of the same name. `process` (e.g. `"Discord"`) helps
bring an already open app to the front.

## Development

```powershell
pnpm hub     # runs the hub in this terminal (+ tray icon; --no-tray to skip it)
pnpm hub:bg  # runs the hub in the background, no console (logs: %APPDATA%\RaidtechEdge\hub.log)
pnpm hub:exe # builds apps/hub/dist/RaidtechEdgeHub.exe (hub + embedded UI, built-in installer)
pnpm dev     # rebuilds the UI on every save → the Edge reloads; preview: http://localhost:5173/widget/preview.html
pnpm test    # hub tests
pnpm typecheck
pnpm package # builds and packages the .icuewidget (official icuewidget-cli)
```

The official CLI is installed with `npm install -g icuewidget-cli`.

Interface texts are written in both languages where they are used: `tr("English", "Français")` (widget: `apps/widget/src/i18n.ts`,
hub: `apps/hub/src/i18n.ts`).

## FAQ

**Can I control Discord from the CORSAIR XENEON EDGE?**
Yes: that is what the Discord module does. Mute / deafen, join voice channels, read and send messages, play soundboard
sounds and answer calls from the Edge's touchscreen.

**Is it free?** Yes, free and open source (MIT license), with no account or subscription.

**Does it break Discord's terms of service?** No. It only uses Discord's official local RPC, with a Discord application
you create yourself. It never reads your account token and never runs as a self-bot.

**Do I need iCUE?** No. Raidtech Edge Hub shows the interface on the Edge in its own window and the Edge's touchscreen
works without iCUE. You can still use it as an iCUE widget if you prefer ([choose](#choose-how-the-edge-shows-it)).
If your PC freezes with the Edge, run it without iCUE and uninstall iCUE. Without iCUE you lose iCUE's own features (its
widgets, the Edge's settings in iCUE).

**Does it work with the iCUE Discord widget or the Stream Deck?** It is independent: it does not need iCUE's Discord
widget or a Stream Deck.

**Is it finished?** Not yet: see the warning at the top. Only the Discord module is functional for now.

## Security

- The hub only listens on loopback (`127.0.0.1` / `::1`).
- WebSocket connections from a website (any `http(s)://…` Origin other than `localhost`) are refused.
- The widget can only launch the entries of your `launcher.json`, by id, and only add apps of the Start menu listed by the
  hub itself: it never sends a path or a command.
- Hub updates are only downloaded from this repository's GitHub releases, and their size and SHA-256 are checked.
- Third-party modules (`%APPDATA%\RaidtechEdge\modules\`) run with the hub's rights: only install code you trust.

## License

[MIT](LICENSE)
