# EdgePlay (game launcher Edge) — design

Date: 2026-12-05. Status: awaiting approval. Name: **EdgePlay** (user's pick), module id **`edgeplay`** (fixed: the
data folder, art URLs and Store entry depend on it). No game launcher named EdgePlay turned up in a web search.

## Why

The Apps page (built-in `launcher` module) is made for apps: Start menu entries, 256 px Windows icons, a flat grid.
It is a poor fit for games. The user wants a separate Edge, so games can get features the Apps page will never have.

The moment it serves: **the user sits down at the PC and picks what to play** on the Xeneon, then launches it with one
touch. It is a chooser, not an in-game companion (that stays the job of per-game Edges like RaiderFlare).

## Goals (first version)

1. **Library of installed games** from Steam (every library folder) and Epic, shown as cover art (portrait 600x900).
   Only installed games, read from disk: no account, no API key.
2. **Game sheet**: touching a cover opens a large view with the game's hero image and logo, a big **Play** button,
   total playtime, last played date, size on disk, and **"Update pending"** when the launcher must download before the
   game can start.
3. **Organize and choose**: Steam's own favorites (and its hidden list, applied), sort by recent / playtime / A-Z,
   favorites of our own for non-Steam games, and a **"Surprise me"** button that picks a random game, weighted toward
   ones not played for a while.
4. **Launch through the game's launcher** (`steam://rungameid/<appid>`, Epic's
   `com.epicgames.launcher://apps/<appName>?action=launch&silent=true`). If the game already runs, bring its window to
   the front instead (same behavior as the Apps page).
5. **Session timer**: while a game runs, the Edge shows it with a session chrono; the Edge Island and `useGlance` show it
   too (`live: true`).
6. Tools and redistributables hidden by default (SteamVR, Steamworks Common Redistributables, Lossless Scaling, …).

## Non-goals (first version)

- Games owned but not installed, installing games, Steam Web API key.
- Online data: news / patch notes, players online, "new patch" badge. (Planned for a second version.)
- Per-game launch actions (open RaiderFlare when ARC Raiders starts, start Lossless Scaling, open Discord). (Second
  version.)
- GOG, Battle.net, EA, Ubisoft Connect, Xbox / Game Pass. Ubisoft and Xbox are present on the user's PC but hold no
  games worth it today; the code should make adding a source easy (one reader per launcher).
- Achievements, friends playing.
- Steam "non-Steam game" shortcuts (`userdata\<id>\config\shortcuts.vdf`, binary VDF): the user has none (13-byte
  file). Later, with GOG and others. *(Builder's call, after the builder check.)*

## Anti-goals

- Becoming the Apps page with nicer tiles: the sheet and "Play" are what set it apart.
- Running a path or a command sent by the Edge: the Edge sends game ids, the hub decides (as in the Apps page).
- Network calls needed to show the library: it must work offline. (Exception: Epic cover art, see below, fetched once
  and cached; a missing cover falls back to a letter tile.)
- Writing to Steam's or Epic's files.

## Constraints

- **Installed Edge**, not built in: lives in `modules/<id>/` in this monorepo, built with `pnpm modules:build`,
  published through the `raidtech-edge-modules` catalogue, later its own presentation repo (like
  `raidoudou/edgecord`, `raidoudou/raiderflare`).
- The build only lets a module import the hub's `i18n.ts`, `module.ts`, `runtime.ts` and the widget's shared libs
  (`hub.ts`, `hooks.ts`, `i18n.ts`, `icons.tsx`, `shell/nav.ts`, `shell/Slider.tsx`, Preact). The Apps page's
  "bring window to front" helper (`apps/hub/src/modules/launcher/front.ts` + `front.ps1`) is private: **copy it** into
  the Edge (decided for v1; exposing it in the SDK is a later option).
- Every user-visible text through `tr("English", "Français")`, PC side and Edge side.
- Sizes in container units; touch targets ≥ 64 px; must work 360–2560 px, horizontal and vertical. Respect Lite mode
  (no blur, no looping animation).
- Hub ≥ the `minHub` that has `useGlance` live + Island (0.12.4 like RaiderFlare).

## Data sources (checked on the user's PC, 2026-12-05)

**Steam**
- Install path: `HKCU\Software\Valve\Steam\SteamPath`.
- Library folders: `<SteamPath>\steamapps\libraryfolders.vdf` (`"path"` entries; the user has `C:\Program Files
  (x86)\Steam` and `Z:\SteamLibrary`).
- Installed games: `<library>\steamapps\appmanifest_<appid>.acf` → `appid`, `name`, `installdir`, `SizeOnDisk`,
  `LastPlayed` (unix s), `StateFlags` (4 = fully installed; other bits = update required / downloading),
  `BytesToDownload` vs `BytesDownloaded`.
- Active account: `HKCU\Software\Valve\Steam\ActiveProcess\ActiveUser` (32-bit account id = `userdata\<id>`). Several
  `userdata` folders exist (`0` and two accounts): use ActiveUser, else the most recent `loginusers.vdf` entry.
- Playtime: `userdata\<id>\config\localconfig.vdf`, `Software/Valve/Steam/apps/<appid>/Playtime` (minutes) and
  `LastPlayed`. Text VDF: a small parser is needed.
- Favorites and hidden: `userdata\<id>\config\cloudstorage\cloud-storage-namespace-1.json`, keys
  `user-collections.favorite` and `user-collections.hidden`, value is JSON `{"added":[appids],"removed":[appids]}`.
  The user has no custom collections today.
- Art: `<SteamPath>\appcache\librarycache\<appid>\<hash>\library_600x900.jpg`, `library_hero.jpg`, `logo.png`,
  `library_header.jpg` (hash folder names vary: search the app folder for the file name). Older Steam layout
  `librarycache\<appid>_library_600x900.jpg` may exist on other PCs: try both.
- Running game: `HKCU\Software\Valve\Steam\RunningAppID` (0 when none), plus process check for window focus.

**Epic**
- Installed games: `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item` (JSON: `DisplayName`, `AppName`,
  `CatalogNamespace`, `CatalogItemId`, `InstallLocation`, `LaunchExecutable`, `InstallSize`). The user has Fortnite.
- Art: `%ProgramData%\Epic\EpicGamesLauncher\Data\Catalog\catcache.bin` is base64 JSON of catalog items with
  `keyImages` (URLs: `DieselGameBoxTall` portrait, `DieselGameBox` wide, `DieselGameBoxLogo`). Download once into the
  Edge's data folder; fallback to the exe icon, then a letter tile.
- No playtime locally: show "—"; last played from our own record (see below).

**Our own record** (`modules-data\<id>\state.json`): our favorites for non-Steam games, hidden ids, last session
start/end and accumulated playtime for games the launcher does not track, the sort choice.

## Approaches considered

- **A. Installed Edge (chosen).** Its own module folder, Store-delivered, updatable without a hub release, optional for
  non-gamers, sits in the same Edge system as RaiderFlare (useful for v2 launch actions). Cost: copy the window-front
  helper.
- **B. Built-in module in the exe** like the Apps page. Reuses `launcher` code directly, but every fix needs a hub
  release, everyone gets it, and it is not an Edge.
- **C. A "Games" tab in the Apps page.** Least code, but it is what the user wants to get away from.

## Design

**PC side (`hub.ts`)**
- Readers per source (`steam.ts`, `epic.ts`) returning a common `Game { id: "steam:<appid>" | "epic:<appName>",
  source, name, sizeOnDisk, lastPlayed?, playtimeMin?, updatePending, installDir, art: { cover?, hero?, logo? } }`.
  Pure parsing helpers unit-tested (VDF, ACF, flags, collections JSON, Epic manifest).
- Scan at start and when the Edge asks; watch the `steamapps` folders and Epic's Manifests folder to pick up
  installs / uninstalls (debounced). `RunningAppID` polled every few seconds only while a client is connected
  (`onClientsChanged`); Epic games: process whose path is inside `InstallLocation`.
- Actions: `list`, `launch {id}`, `favorite {id, value}`, `hide {id, value}`, `sort {by}`, `surprise` (returns an id;
  random, weighted by days since last played), `state` (running game + session start). Events: `changed`, `running`.
- Art served at `/m/<id>/art/<key>.(jpg|png)`; only files the hub found itself (key → path map), never a path from the
  Edge.
- Launch: if the game runs, focus its window (copied front helper, matched by process inside the install dir), else
  ShellExecute the launcher URI, then raise the new window.

**Edge side (`view.ts`)**
- Grid of portrait covers; the running game and the last played one on top. A bar: sort, "Surprise me".
- Game sheet: hero image, logo, Play (or "Running · 1 h 12" with a "Bring to front" button), playtime, last played,
  size, "Update pending" badge. Favorite and hide toggles.
- Island + `useGlance`: running game name and session time, `live: true`.
- Own icon and brand color, no Steam / Epic logos.

**Decided after the builder check (my calls, to be confirmed by reading):**
- **Favorites and hidden on every game.** Steam's favorites and hidden lists are the starting values. A toggle on the
  sheet writes an override for that game in `state.json` (`favorites: {id: bool}`, `hidden: {id: bool}`), which wins
  over Steam's lists. Unhiding a game Steam hides is allowed. Hidden games are reachable from a "Hidden" entry in the
  sort bar. Steam's files are never written.
- **Running game is watched all the time the hub runs**, not only while a Xeneon is connected: reading
  `RunningAppID` every 5 s is cheap; the Epic process check runs on the same tick, only when Epic games exist. Every
  session (Steam and Epic) is recorded in `state.json` (start time for the chrono; for Epic, also last played and
  accumulated playtime). Steam playtime and last played still come from Steam.
- **Delivery:** build and validate on the device, then publish to the `raidtech-edge-modules` catalogue like the
  other Edges (release flow of the repo). The presentation repo comes later, not in this plan.
- The copied `front.ps1` matches windows by process name; it gets a small change to match a process running from the
  game's install folder.

## Left to the builder

- Exact layout and visual style of the grid and sheet (horizontal and vertical), within the repo's existing look.
- Polling intervals, debounce times, cache sizes.
- How "Surprise me" weights (any reasonable formula favoring long-unplayed games).
- The exact list of tool app ids hidden by default.
