# Roadmap

## v0.1 (done)
- pnpm monorepo: `widget`, `hub`, `protocol`
- Hub: localhost WebSocket, module routing, Origin check, external modules, tests
- Widget: shell (dock, navigation, reconnection, toasts), adaptive horizontal/vertical
- Modules: Home, Apps (launcher + 256 px Windows icons), System (CPU/RAM)
- `.icuewidget` package validated by the official CLI

## v0.2 — Validation on the device
- [x] Install the widget on the XENEON EDGE (import OK, hub connection OK)
- [x] Check touch (launching apps from the screen) and the Origin sent by iCUE (`null`)
- [ ] Measure the 8 layouts, adjust the CSS
- [x] Hub: tray icon (menu, connection status), start with Windows, no console window, log file
- [x] Interface served by the hub: updates without re-import, automatic reload
- [x] Hub: single executable (Node SEA) that installs itself (per user, start with Windows, uninstall), automatic restart after a crash
- [x] Hub: icon and version info in the exe
- [ ] Hub: code signing
- [x] Launcher: add apps from the PC (Start menu, with their icons), drag and drop, favorites, opened app brought to the front

## v0.3 — Discord module
- [x] Connection to Discord's local RPC (Discord developer application, local OAuth) — see [DISCORD.md](DISCORD.md)
- [x] Current voice channel, who is speaking, Mute / Deafen
- [x] Discord terms: RPC voice scopes reserved to the app owner + testers → each user creates their own application
- [x] End-to-end validation with a real application (authorization, channel, who is speaking, mute/deafen)
- [x] Hub: the tray menu froze (blocking stdin read in tray.ps1)
- [x] Leave the channel, per-participant volume, channel list to join
- [x] Favorites / recent, chat (images, links, replies, reactions), pinned text channel
- [x] Discord-like interface: server bar, channel list, call, chat, controls
- [x] Camera, screen share, soundboard, audio devices, notifications, incoming call, sending messages
- [x] Bigger touch interface (adjustable size: normal / large / extra large), DMs and groups, recent servers in the column, all-servers menu (pinned first), streams, system messages, big chat
- [ ] Validate on the device: sending, notifications, incoming call, camera / share

## v0.4 — Hub
- [x] Time next to the hub status in the dock, hub panel (version, connection)
- [x] Update Raidtech Edge Hub from the Edge (GitHub releases, SHA-256 check), automatic reload of the Edge
- [x] English by default, French option (tray menu and hub panel)
- [x] GitHub Actions: build the exe and the `.icuewidget` on each version tag (kept with the run, attached to the release by hand)

## v0.5 — Music module
- [x] Now playing from Windows' media sessions (any player: Spotify, YouTube Music, browsers, VLC…): artwork, accent color, position
- [x] Play / pause, next / previous, seek, shuffle / repeat, choice of the player when several are open
- [x] Volume mixer: master volume and per-app volume / mute (Core Audio)
- [x] Synced lyrics (lrclib.net, looked up only when the lyrics panel is open)
- [x] Now playing card on the home screen
- [ ] Validate on the device (touch on the seek bar and the volume sliders)
- [ ] Output device switch (speakers / headset)

## v0.6 — Media module
- [x] "Music" becomes "Media" (videos too)
- [x] Full-size artwork: from the player (YouTube Music, Spotify), else a Deezer search on the same track
- [x] Volume bar controls the player itself: YouTube Music (API Server plugin) and Spotify (Web API, Premium); PC volume otherwise
- [x] Queue of the linked player: YouTube Music (play / remove a track), Spotify (read only) and Spotify playlists (Premium to start one)
- [ ] Validate on the device with YouTube Music and Spotify linked

## v0.10 — Installable modules and the Store
- [x] Installed modules: `modules\<id>\manifest.json`, PC side and Edge side, loaded / reloaded / removed while the hub runs
- [x] `window.RaidtechEdge` (Edge) and `globalThis.RaidtechEdgeHub` (PC): modules share Preact, the hub connection and the language
- [x] Module data in `modules-data\<id>` kept when a module is removed
- [x] Control panel → Modules: show / hide and order the dock (saved by the hub, shared by every screen; replaced in 0.12)
- [x] `pnpm modules:build`: Discord built as an installable module (proof)
- [x] Catalogue repository ([`raidtech-edge-modules`](https://github.com/raidoudou/raidtech-edge-modules)), CI, `catalog.json` pinned to a commit, SHA-256 of every file, revocation list
- [x] Store on the Edge: discover, install, update (one or all), uninstall, erase kept data
- [x] Discord leaves the exe: installed from the Store, and installed by itself for those who had set it up
- [ ] Phase 4: unverified modules, isolated

## v0.11 — The Edges app
- [x] Installed modules are called "Edges"; the device is "the Xeneon" in the interface
- [x] Edges app in the dock: every Edge as a tile with a line of live state (`useGlance`), (0.12.4: big app icons sized to fill the screen, the Store's Edges included, drag to sort and favorites like the Applications page, Discord shows the server and who is in voice)
- [x] Pin an Edge to the dock (long press or ⋯: pin, update, see in the Store, uninstall); the others stay in the app
- [x] An Edge outside the dock: its alert lights the Edges button, its island still shows
- [x] Discord with `useGlance` published in the catalogue (raidtech-edge-modules): in EdgeCord since 1.1.0
- [ ] Validate on the device: long press, tiles, pinning

## v0.12 — A dock like the Windows taskbar
- [x] Home, Edges and Apps fixed at the top, then up to 3 apps of the user's (`DockLayout.slots`)
- [x] Long press on the dock: edit mode; drag to move, cross to remove, + to add from the list of apps
- [x] Every app on the home screen; the control panel loses its Dock section (Edges folder moves to Settings)
- [ ] Validate on the device: long press and drag with a finger

## v0.13 — Lite mode and crash logs
- [x] Lite mode in the control panel (off by default): no blur, looping animations play once (loading indicators keep moving), EdgeCord and RaiderFlare go calm, RaiderFlare's radar still
- [x] hub.log moves to hub.old.log past 1 MB (checked while running); a crash's reason and the worker's stderr go to hub.log
- [ ] Validate on the device: does Lite mode stop the AMD driver freezes?
- [x] 0.13.1: Media and System are in the Edges app too (built in: open and pin only); the Edges app loses its favorites
- [x] 0.14.0: add-on modules (an Edge can carry add-ons from the Store, shown on its sheet and nested under it); RaiderFlare 1.7.0 hosts add-on tabs; FlareSync 1.0.0, a RaiderFlare add-on showing the user's ArcTracker account
- [x] 0.14.1: the Store no longer leaves an add-on installed alone when its parent is uninstalled during its download; FlareSync 1.0.1: a clear error with Try again when its hub side is not running, recycle stacks valued by their materials, stash value with the overflow, sync time moved by the after-match rounds check, pop-ups wait for an island to show them, a slimmer pop-up in RaiderFlare's top bar
- [x] 0.15.0: an Add-Ons tab in the Store; patch notes for updates (manifest `changelog`: in the Updates tab, on the card, and a What's new window once an update is installed)
- [x] 0.15.1 / EdgeCord 1.2.3–1.2.4: an Edge's island never pushes the view down nor covers a button or text on the home screen and in EdgeCord: it slides to a free spot (spring), or shrinks away while there is none
- [x] 0.16.0 / EdgeCord 1.3.0: the hub draws the Edge Islands (apps/widget/src/islands): Edges describe them with `useIsland`; placement on every view, one set of animations, arbitration by priority (dots for the others, a tap brings one forward), swipe away, island settings (move / hide / stay, top or bottom, 1–3 at once, animations, quiet while playing, per Edge) and recent pop-ups in the control panel
- [x] 0.16.1 / EdgePlay 1.3.0 / RaiderFlare 1.12.0 / FlareSync 1.7.0: EdgePlay (game running, `game: true`), RaiderFlare (raid HUD as `Custom`, an alert while downed; condition reminders) and FlareSync (add-on `useIsland`, its `Island` kept for RaiderFlare's top bar) describe their islands; a dot without a title shows the Edge's name
- [x] 0.16.2: islands slide to their new place when the view changes (the dodge follows the keyed `.stage` instead of resetting); decoration (aria-hidden and not touchable, or a backdrop picture) is no obstacle, so the islands show in RaiderFlare
- [x] 0.16.3 / EdgeCord 1.3.1: default island v2, same look a notch finer: a light on the top edge and a two-layer shadow, the speaker's ring breathes, "+N" as a round chip, hang-up fills like a clock while held, rings from Answer, the time bar in the Edge's color (`color` → `--isl-tint`) on a rail, the width slides between two views, a dot whose island changed glows with a red mark; EdgeCord's call shows its length
- [x] 0.16.4: an island that is only a picture is a round pill with the picture in its middle (`solo`), a lone dot too; the islands center on Home's info panel (`data-island-home`); the placement measures where the row lays them out, so an old-style Edge's empty box no longer pushes them aside
- [x] 0.16.5 / EdgePlay 1.7.0: an island may give a `backdrop` picture, a `poster` or `ring` picture, a `live` dot, a short clock and a `slim` view used while it shares the row; EdgePlay's island is a poster with the game's art alone, the round cover with an hour ring and h:mm next to others; a text with no picture before it gets the same room on both sides
- [x] EdgeStart 1.7.1: EdgePlay renamed EdgeStart (on screen, Store, README); the id stays `edgeplay` so installs, settings and playtime carry over
- [x] 0.16.6: the island settings come down to a "Turn on Edge Island" switch; islands always move away from buttons and text, sit at the top and show as many as fit (3, slim side by side), whatever an older version saved
- [x] 0.16.7 / EdgeCord 1.4.0 / RaiderFlare 1.13.0 / FlareSync 1.8.0: every island has a compact view next to others (slim, which may give its own Custom); a picture alone gets its time left as a ring, its count on it, a + or − for join / leave. EdgeCord: the speaker, h:mm and the mic in a call, the caller and Answer, a round avatar for a message or a join; RaiderFlare: shield and health rings with the magazine, a red "!" when downed, a condition's icon in an emptying ring; FlareSync: the glyph in an emptying ring
- [x] 0.16.8: all islands share one bar on the Edge that resizes instead of new pills; from the widest to the narrowest, left to right; while the row is too wide the least important goes compact (the narrowest first), then waits in +N; notifications stay whole the longest, then EdgeCord; an Edge's notification takes its island's place while it lasts (an EdgeCord message over the call, a FlareSync pop-up over the raid)
- [x] 0.16.9: the island bar is steady: an island is placed once measured (not at 0 then moved), a compact island grows back only with 16 px to spare, two islands swap places only for 24 px of difference, a slide cut short goes on from where it is; the placement goes by the bar's final width (not chased mid-slide) and the bar compacts to fit in the widest free gap of the view rather than hiding
- [x] 0.16.10: the islands glide sideways without a spring (0.62 s soft ease-out on the GPU) and the bar's width slides on the same curve and time; islands can no longer be swiped away (onDismiss kept in the API but no longer called)
- [x] Island cosmetics (Store tab "Cosmetics", CSS-only packages in the catalogue): Liquid glass, Edge tint, Notch, Sound aura — design canvas https://claude.ai/artifact/LCtZoJmFBVfxtrmcrANj99
  - [x] 0.16.20: groundwork: island setting `skin` (a package id, "" = default), `data-skin` on the host, `data-edge`, `data-view`, `--isl-level` / `data-speaking` on the islands; DESIGN.md: its rules are for the default look, skins and Edges may look their own way (Lite mode, touch size and contrast still hold)
  - [x] 0.16.21: a `cosmetic` kind (`target: "island"`, only a style): the hub loads it without a hub module, the interface loads its stylesheet and swaps it in place, Discover and Edges leave it out; the catalogue's check (raidtech-edge-modules#78) refuses anything that runs, `@import`, outside `url()` and rules not under `[data-skin="<id>"]`
  - [x] 0.16.22: the Store's Cosmetics tab: the default look and every skin (catalogue or local folder) as cards, Install then Wear, the one worn marked with the selection recipe; uninstalling the worn skin goes back to the default; skins also listed in Installed (Open leads to the tab); on a narrow slot the Store's header drops the catalogue time to stay on one line
  - [x] The four skins 1.0.0 in the catalogue (raidtech-edge-modules#79), sources in `cosmetics/`: Edge tint (each island in its Edge's colour: halo behind the picture, hairline, rail), Liquid glass (frosted bar, top highlight, glass ring on who speaks; smoked without blur in Lite mode), Notch (the bar hangs from the top edge like a notch, rounded fillets), Sound aura (an aura in the Edge's colour and a small equalizer while someone speaks); the catalogue's check reads selectors with `:is()` / `:not()` lists whole
  - [x] 0.16.23: "Cosmetics" renamed **Styles**, with a filter on what they dress (Edge Island for now: the dock, the home… can follow); styles add up, one per slot (`shape`, `material`, `effect`), a manifest's `conflicts` for what cannot go together, a card says "Replaces …" first, tapping Worn takes one off, Default takes them all off; island setting `skins` (a list; the old `skin` is read); a material gives its surface as `--isl-black` / `--isl-surface` so a shape carries it; an island's backdrop (EdgeStart's game art) fades out to transparent instead of black, so styles show under it; the four styles 1.1.0 with their slots and `[data-skin~="<id>"]` (the catalogue's check asks for `~=`)
  - [x] 0.16.24: styles that combine by construction: each slot owns its elements and properties (shape: the bar's place and outline, `--isl-bar-radius` / `--isl-part-radius`; material: the surface as variables, `--isl-edge`, `--isl-art-filter`, the islands' fill and rim `.hisl::after`; effect: its own layer `.hisl-fx` beside each island, unclipped); tones moved to the rim; the catalogue's check refuses a rule that steps on another slot, unless the style declares `"conflicts": ["slot:<slot>"]` (wearing it then takes that slot off); an island's picture (EdgeStart's game art) is a glow faded in and out on both sides, dimmed with the bar's surface, under the rim, in every look; the four styles 1.2.0 on this contract (Edge tint's ring and halo over the art, the art frosted by Liquid glass, every layer following the Notch, Sound aura on `.hisl-fx`)
  - [x] 0.16.25: a style's button says **Activate** / **Active** (was Wear / Worn); the README demo shows the Styles tab
- [x] 0.16.26: the Apps page cleaned up to DESIGN.md: favorites and other apps centered on the stage at the width of the fuller row, group titles in sentence case ("Other apps"), tiles with a neutral edge and a still ring when launched (no glow), buttons and spacing on the shared sizes, the add sheet's selection recipe, focus rings; tiles moved while rearranging (Apps and Edges) glide without overshooting
- [x] 0.16.27: the Apps page's **Add apps** sheet fills the screen (16 columns flat, 4 upright: about 2.5 screens of apps to scroll instead of 5 to 6), its close button round at 52 px (it was a 73 × 29 oval: its size variable only exists in the control panel), names and search at the interface's sizes
- [x] 0.16.28: the Edge Islands cleaned up after an inspection of every case (tools/island-lab): upright, the home screen leaves the islands room above the clock (they hid there); a muted mic is a white switch instead of the hang-up red, a button to hold shows a thin ring, a count is white instead of alert red, the short and long clocks match, the picture's ring takes the Edge's color, one green, two text whites, neutral greys from the palette, lighter separators, no blur in the islands' motion, the speaker's face no longer grows over its neighbors
- [x] 0.16.29: upright, the Edges app's title and buttons start under the islands' row, as Home's clock does: with two Edges or more the bar found no gap beside them and hid (seen in the island lab's new "In context" group; the contact sheet now draws the islands alone, the whole screen only where it counts)
- [x] RaiderFlare 1.13.2: a reminder's condition icon in the islands' round picture (dots, recent pop-ups) is served squared with a margin (`/icon/sq/`, `squareSvg` in hub.ts), so the wide Ceasefire icon keeps its sides and none touches the circle
- [x] 0.16.30: with "Keep the mouse off the Xeneon" on, the cursor no longer gets stuck in the corner between the main screen and a narrower Xeneon: a move past the Edge's ends, onto no monitor, was let through and Windows 11's "Ease cursor movement between displays" put it on the Edge, where the fence sent it back again and again; such a move now slides along the main screen's border
- [x] 0.16.31: the hub's window on the Xeneon can step aside for another program's own window (`RaidtechEdgeHub.screen`, for Edges): it hides and leaves a 24 px strip with a grip on the dock's side (left, at the bottom upright); a swipe from it toward the middle brings the window back
- [x] 0.16.32: the strip left while the window steps aside is see-through: only its grip shows over the other program, and the whole strip still takes the swipe
- [x] 0.16.33: any program's window can go full screen on the Xeneon and back exactly where it was (`RaidtechEdgeHub.windows`, for Edges), by a tap or dropped there with the mouse; given back when it is closed or minimized, when the hub stops, after a crash (`placed-window.txt`) or when the screen is unplugged; `pnpm test:windows` tries it on real windows
- [x] EdgeCord 1.4.2: bug fixes: the authorization survives a PC started without network, a failed setup starts over, no
  one of the previous channel left in the new one, chats switch cleanly and keep their drafts, the clipboard and an
  unfinished Discord message come back after sending, the mic closes when the view goes while held, Discord's formatting
  and spoilers, streamer mode hides every private name, Decline in the compact island
- [x] EdgeCord 1.5.0: hold a picture in the call to mute that person for you (ring, then the badge flies to its corner), volume profiles, favorite sounds as keys, editable quick replies, ringing that stops with the caller, real channel names in messages, clear messages for a wrong Discord ID or secret
- [x] EdgeCord 1.5.1: a tap on someone in the call opens their panel again on the touchscreen (the touch's late click closed it)
- [x] EdgeCord 1.6.0: hide the chat (the call takes the width, the chat becomes a tab); links, messages, camera and declined calls go to the Discord EdgeCord is connected to, not to Canary or PTB
- [x] EdgeCord 1.6.1: new logo in the Edges' style (indigo tile, ink avatars with the hard shadow, the speaking ring and the voice in green), the voice in place of the Xeneon bar
- [x] EdgeCord 1.7.0: favorite friends (where they are in voice, Join) and an alert when one comes to voice on any server or when a favorite channel opens, in EdgeCord and in the island; the bell and the direct messages can be cleared; upright, the call's keys are two rows; `pnpm test:touch` taps EdgeCord with real touch input before each release
- [x] 0.16.33: a web page in a sandboxed frame can no longer drive the hub: it has the same `Origin: null` as the iCUE widget, which is now also told by its engine (`QtWebEngine` in the User-Agent)
- [x] 0.16.33: a site that points its own name at 127.0.0.1 (DNS rebinding) can no longer read the hub's pages: only requests whose `Host` is `localhost`, `127.0.0.1` or `[::1]` are served; a path with a broken escape gets 400 instead of an error in `hub.log`
- [x] 0.16.33: the installers downloaded for earlier updates are removed from `%TEMP%\RaidtechEdgeHub-update` (one stayed per update, the size of the hub each): when a new one downloads, and shortly after the updated hub starts
- [x] DiverLink 1.0.1 / RaiderFlare 1.13.4: an Edge updated or uninstalled while it was asking its servers no longer goes on asking them in the background until the hub restarts (the round on its way planned the next one after `stop()`)
- [ ] From users' feedback (no iCUE here to test with): the iCUE widget still connects after 0.16.33; if not, `hub.log` has the User-Agent it sent
- [ ] Styles for more than the islands (the dock, the home screen, the whole theme) under their own filters; trying a style for a few seconds before wearing it; a picture of the look on each card
- [x] RaiderFlare 1.8.0 / FlareSync 1.4.0: ARC data from RaidTheory's arcraiders-data (modules/arc-raiders/arcs.ts): an "ARC here" list on each map card; FlareSync's needed items tell slots, kilos and what can be crafted now, "Where to find" adds the ARC's threat and weak point, crafting and traders' limits; an Upgrades page
- [x] RaiderFlare 1.9.0 / FlareSync 1.5.0: the 24 ARC from arctracker.io/arc (all maps, official French names, how they move, toughness, spawns per map and the conditions that bring more, detection range)
- [x] FlareSync 1.8.1: after a match, the rounds checks start at +15 s and +30 s (ArcTracker has the raid ~15 s after the end), then +1, +2, +3, +5 min; the hub's log says when a match ended, when the new raid was found and when it gave up
- [x] RaiderFlare 1.13.3 / FlareSync 1.8.2: new logos in the Edges' style: the flare, its trail, its halo and its light on the ground, on copper (`#BE7B4F`, its islands' tint too), with a dock mark from the same shapes (three bigger dots); a raider's backpack with the sync arrows around a check, on steel gray (`#8593AD`)
- [ ] Validate on the device: FlareSync pages on the Xeneon, side by side with the ArcTracker app (room per page, text size, image scrolling in iCUE)

## v0.14 — EdgeStart (first named EdgePlay)
- [x] Installed Steam and Epic games as covers
- [x] Game sheet: hero, logo, Play, playtime, last played, size, update pending
- [x] Steam favorites and hidden list, with overrides on the Edge
- [x] Sort (recent / playtime / A-Z) and Surprise me
- [x] Launch through Steam / Epic; a game already open is brought to the front
- [x] Session timer in the Edge, the Island and the Edges tile
- [x] 0.2.0: eight views, Classic (Featured, Full grid, Shelf, Carousel, List) and Creative (Cartridges, Horizon, Moons), picked on a Settings page (gear in the top bar) with an illustrated card per view
- [x] 0.2.0: Animations switch in Settings; one-shot animations only, off in Lite mode
- [x] EdgeStart 1.7.4: Star Citizen and Roblox, which Steam does not sell, get a cover, banner and logo picked from SteamGridDB (`KNOWN_ART` in storeart.ts) instead of letter tiles
- [ ] Validate on the device: Play, a game started from Steam, Bring to front, the Island, vertical layout, the eight views
- [x] Published in the catalogue (raidtech-edge-modules) since 1.0.0
- [ ] v2: news / patch notes, players online, per-game launch actions (open RaiderFlare, Lossless Scaling)

## DiverLink (Helldivers 2)
- [x] 1.0.0: the Galactic War from the game's own servers (`api.live.prod.thehelldiversgame.com`, the community mirror `api.helldivers2.dev` as a backup), read every minute while a screen is connected: the Major Order (objectives worded per task type, progress, time left, medals), the planets fought over (liberation or defense, progress, enemy regeneration, Helldivers there, time before a defense is lost), the dispatches of the last two weeks, in English or French (Accept-Language)
- [x] 1.0.0: planet names in both languages from helldivers-2/json, shipped (`modules/tools/hd2-planets.mjs`) and updated once a day
- [x] 1.0.0: Edge Island pop-ups when the war moves (new Major Order, a defense starting, a planet held, lost or liberated), each kind switchable, optionally only for the Major Order's planets; a red dot on its icon until a new order is seen
- [x] 1.0.0: dressed like the game's own menus, with no game art or font: near-black panels with thin hard edges, Windows' Bahnschrift in capitals, planet names in hazard yellow, blue labels, each planet framed in its enemy's color with the faction in a band, striped bars (blue what we hold, the enemy's color what is left), hatched tabs, a square switch
- [x] 1.0.0 in the Store (2026-12-24), with its presentation repo and catalogue page
- [ ] v2: planet regions (cities) and their liberation, active effects (the game's galactic effects), the Major Order's planets on a small map
- [ ] Stratagem pad (a tap types the stratagem's code into the game): only if sending keys to the game proves safe with its anti-cheat (GameGuard), off by default

## EdgeFin (Jellyfin) and its add-on MPV Shim
- [x] EdgeFin 1.0.0: signs in to the user's own Jellyfin server (10.9 or newer) with Quick Connect (servers found on the network, or an address typed; no password on the Xeneon, the token stays on the PC); any Jellyfin app that takes remote control can be chosen as the player
- [x] EdgeFin 1.0.0: Now playing (timeline with chapters, ±10 / 30 s, volume, audio and subtitles in one tap, skip the intro, recap and credits when the server has media segments), home (continue watching, next up, latest per library), library with order, not watched and search, a page per film, series, album or collection (resume, from the start, shuffle, queue, watched, favorite)
- [x] EdgeFin 1.0.0: plays on the Xeneon itself ("This screen" among the players): films, series (the next episode by itself) and music, the file as it is when this screen can read it, else converted by the server (HLS, `hls.js`); text subtitles over the picture, the others drawn by the server; full screen on a tap; a film waits while another view is shown, music goes on; where it was left is told to the server
- [x] EdgeFin 1.0.0: Edge Island while something plays (poster, pause, skip button during an opening), a ring of the time when compact
- [x] MPV Shim 1.0.0 (add-on, a tab in EdgeFin): Jellyfin MPV Shim on this PC: running or not, start, show its window, close, a remote pad for its library, full screen, screenshot
- [x] MPV Shim 1.0.0: optional direct link with its mpv (one line added first in its `mpv.conf`, a copy kept, removed in one tap): speed, subtitle and audio delay, subtitle size, chapters, frame by frame, stats
- [x] A made-up Jellyfin server for the tests and to look at it without anyone's library (`tools/demos/fakes/jellyfin-server.mjs`; `jellyfin-fake` then `hub-dev-jellyfin` in `.claude/launch.json`)
- [ ] Validate on a real server: films played on the Xeneon (direct, converted, full screen, 4K / HDR), a TV and MPV Shim as players, tracks, media segments, the direct link after MPV Shim restarts
- [x] Published in the Store (2026-12-24), with its page [raidoudou/edgefin](https://github.com/raidoudou/edgefin)
- [ ] With MPV Shim or the Xeneon playing, Windows' media session shows the same film in Media: one island for both

## CockpitSwap (Star Citizen)
- [x] 1.0.0: hands the Xeneon to Spooner Systems (CitizenSpooner's free Star Citizen dashboard, installed by the user, not included): finds it in the usual folders or the running copy (or the user picks the exe), starts it, steps the hub's window aside once it runs, comes back on a swipe or when it closes; says when it is set to a floating window, or when the hub runs inside iCUE
- [x] Validated on the device (2026-12-21): switching to Spooner Systems and back
- [x] 1.0.1: new logo in the Edges' style (cyan tile, an ink MFD with the hard shadow, a bright ship on its screen, two arrows to swap pages), in the view's header too
- [x] 1.1.0: Spooner Systems set to a floating window works too: the hub puts that window full screen and back (hub 0.16.33+; older hubs still ask for another setting)
- [ ] Validate on the device: upright, the floating window with the real app
- [ ] Maybe: an island fed by its local server (hull, shields, quantum ETA), only with CitizenSpooner's agreement

## Captuwured (clips and screenshots)
- [x] 1.0.0: talks to the Captuwured app on this PC over its named pipe (`\\.\pipe\captuwured`, JSON lines, protocol 1; nothing on the network): Clip, Screenshot, Start, Stop (held), what it does now, the latest captures with their pictures and Open on the PC; an Edge Island for 5 s when a capture is saved (hotkeys included) or fails; says when the app is closed, too old or newer than the Edge. Needs a Captuwured version with **Control from other devices** (Settings > General)
- [x] 1.1.0: enlarged screenshots (hotsampling), ×2, ×3 and ×4: of the game, wherever the focus is. The buttons show when the app says in its `hello` that it has the order (`hotsample`), so from Captuwured 0.1.4; with 0.1.3 they stay hidden and the rest works; off without a game; the card says when the game did not follow and the picture is a normal one
- [ ] Validate on the device: the buttons in a game, the island, vertical layout
- [x] Its page and catalogue entry, prepared locally (`X:\Dev\captuwured-edge`, branch `captuwured-1.1.0` of `raidtech-edge-modules`)
- [ ] Publish, once Captuwured 0.1.4 is released: push both, date the changelog, link it in the README's Edges table

## AppSwap
- [x] 1.0.0: the open windows as a touch list with their icons, one tap sends one full screen to the Xeneon, "Show it" and "Put it back" after a swipe, drag and drop with a switch; says when an app runs as administrator or keeps its own size
- [x] Its name, its logo (the arrows that send a window down and back), its page and demo, ready locally
- [ ] Publish: hub 0.16.33, the page's repo, the catalogue page, the Store release
- [ ] Validate on the device: the swipe by finger, a real mouse with "Keep the mouse off the Xeneon" on, upright, screens with different scaling, unplugging, a game
- [ ] Maybe: favorite apps sent there in one tap, or by themselves when they open

## Later (ideas)
- Spotify account features (like a track, queue, playlists): needs each user's own Spotify developer app
- CPU/GPU temperatures (iCUE sensors or LibreHardwareMonitor)
- OBS, weather, timers
