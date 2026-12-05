# EdgePlay view modes and Settings page — design

Date: 2026-12-05. Status: approved. Builds on
`docs/superpowers/specs/2026-12-05-game-launcher-edge-design.md` (EdgePlay v1). Same branch (`edgeplay`): v1 is not
published yet, the first published EdgePlay carries both.

## Why

After installing EdgePlay v0.1 the user asked for "one or more other ways to view the games" and "animations". We went
through interactive mockups together (classic views, creative views, space views, orbit views). The user wants **all
five classic views and three creative ones**, chosen in **a Settings page inside the Edge** (like RaiderFlare's), with a
**picture of each view** so the choice is obvious. The library is the same; only how it is laid out and how it moves
changes.

## Goals

1. **Eight views**, one active at a time, in two groups.
   - **Classic**: À la une (Featured), Grille complète (Full grid), Étagère (Shelf, today's view), Carrousel (Carousel),
     Liste (List).
   - **Creative**: Cartouches (Cartridges), Horizon, Lunes (Moons).
2. **Settings page** (Réglages) inside EdgePlay: a card per view with a still illustration, its name and one line;
   touching a card applies the view at once. Plus an **Animations** switch.
3. **Animations**: short one-shot motion that makes the Edge feel alive (views coming in, tiles arriving, the sheet
   opening, orbits turning with momentum). Never looping.
4. The choice (view, animations) is remembered by the hub, in `state.json`, and survives restarts.

## Non-goals

- Live miniature previews in the Settings page (each card is a still drawing).
- Per-view options (density, sizes, which info shows).
- The other proposed views: Système solaire, Constellation, Hangar, Hyperespace, Radar, Carrousel orbital, Anneaux,
  Treemap, Timeline, Roulette, Duel, Affiche, Rayons, Podium, Polaroïds. Not now.
- Changes to the game sheet, the Island, the glance, launching, the hub's library logic.

## Anti-goals

- **Moons that overlap** in Lunes, at rest or while turning, whatever the number of games and the screen. The user
  asked for this explicitly ("les lunes ne se superposent jamais et ça n'impacte pas la lisibilité").
- **Pages** in Lunes: the user rejected them; the orbit turns, the library loops through a gate.
- Anything that loops (spinners, pulsing, twinkling stars), blur, animated filters. The Xeneon froze in December with an
  AMD driver hang tied to iCUE's QML renderer that hosts the widget; motion must stay cheap.
- A view where the Play action needs more than: touch the game, then Play (Lunes is the exception the user validated:
  touch a moon, touch the centre to open the sheet, Play).

## Constraints (unchanged from v1)

- Installed Edge in `modules/edgeplay/`, only shared imports the build allows (Preact, `hooks.ts`, `hub.ts`, `i18n.ts`,
  `icons.tsx`, `shell/nav.ts`, `shell/Slider.tsx`). RaiderFlare's `SettingsPage`/`Toggle` live in its own module: do not
  import them, build EdgePlay's own (same look as the rest of EdgePlay).
- Every visible text through `tr("English", "Français")`.
- Container units, touch targets ≥ 64 px on the device, 360–2560 px, horizontal **and** vertical.
- Lite mode (`useLite`): no motion at all apart from state changes, no blur.

## Approaches considered (for where the view is chosen)

- **A. A Settings page inside EdgePlay (chosen by the user).** A gear in the top bar opens a page of illustrated cards;
  the same page holds Animations and future settings. Same pattern as RaiderFlare.
- **B. A quick switcher in the sort bar** (strip of thumbnails over the library). Faster to flip views, but the bar is
  already full and there is nowhere to put other settings.
- **C. Choose in the Raidtech Edge Hub on the PC.** Simplest to code, but the view is chosen away from the screen it
  changes.

## Design

### Data and hub

- `state.json` gains `view: ViewId` and `animations: boolean`. `ViewId` =
  `"featured" | "grid" | "shelf" | "carousel" | "list" | "cartridges" | "horizon" | "moons"`.
- Default for a fresh install: **`featured`** (À la une) *(my call: most of the time you relaunch the game you played
  last, and À la une puts it under the finger)*; `animations: true`. An unknown or missing value falls back to the
  default (same tolerant parsing as `sort`).
- `EdgePlayState` gains `view` and `animations`. New hub action **`options { view?, animations? }`**: validates,
  saves, answers the new state and emits `changed`.
- Art: **Grille complète** needs landscape art. Add `header` to `Game.art` / `GameView`: Steam
  `library_header.jpg` (same search as the other kinds, with the localized / `header_*` fallbacks), Epic
  `DieselGameBox` (wide) cached like the cover. Missing header: the cover centred on a tinted band, then the letter
  tile.

### Shared frame (every view)

- Same top bar as today: title, sort tabs (Récents, Temps de jeu, A-Z, Masqués), Surprends-moi, plus a **gear button**
  (Réglages) at its right end.
- Same list and order as today (`shelfGames`: running game first, favorites, then the sort); the Hidden tab shows
  hidden games in the current view.
- Same loading, empty and "no hidden games" states.
- Every view shows the running game as running (the "En jeu · 0:42:10" clock) and, where there is room for a badge, the
  favorite and update-pending badges. Touching a game opens the sheet unless the view says otherwise below.
- Surprends-moi opens the sheet of the picked game in every view.
- **The "lead game"** (hero of À la une, starting centre of Lunes, starting selection of Carrousel and Horizon) is the
  running game, else the most recently played one, **whatever the sort** *(my call: these views are about picking up
  where you left off)*; the other games follow the list order. On the Hidden tab, the lead game is the first hidden one.
- Hidden games shown on the Hidden tab behave like any other (selectable, playable).
- **Where you were survives the sheet** *(my call)*: the selection, the Lunes centre and orbit offset, the cartridge in
  the slot and the scroll position are kept in the Edge (module-level, not sent to the hub) so Back from a sheet returns
  to the same place. They reset when the view, the sort or the tab changes.
- Every Jouer outside the sheet calls the same launch path as the sheet's Play (same busy state, same error toast,
  "bring to front" when the game already runs).
- English names *(my call)*: Featured, Full grid, Shelf, Carousel, List, Cartridges, Horizon, Moons; groups Classic and
  Creative; page Settings, section View and Display.
- One component per view (`views/<Name>.tsx`), all with the same props (games, running, open sheet, play, calm); the
  shell picks the component from `state.view`. Views keep no state the hub needs.

### The eight views

Horizontal is the Xeneon lying (2560×720); vertical is the Xeneon standing (720×2560).

1. **À la une (featured).** The first game of the list (running, else last played) big: hero image, logo, **Jouer**
   (or "Revenir au jeu" when running) that launches directly, playtime and last played. The others as smaller covers
   beside it (horizontal) or below it (vertical), scrolling. Touching a small cover opens its sheet.
2. **Grille complète (grid).** Landscape header banners in rows (two rows lying, as many as fit standing), sized so the
   whole library fits without scrolling when it can; scrolls when it cannot, never shrinks banners below a readable,
   touchable size.
3. **Étagère (shelf).** Today's view, unchanged: a row of portrait covers lying, a grid of covers standing.
4. **Carrousel (carousel).** The selected cover big in the middle with name, playtime and Jouer under it; neighbours
   smaller on each side. Swipe or the side arrows move one game; touching a side cover brings it to the middle;
   touching the middle one opens the sheet. Standing: the same along the vertical axis.
5. **Liste (list).** One line per game: small cover, name, playtime, last played, size, Jouer at the end. Touching the
   line opens the sheet; Jouer launches. Two columns lying when width allows, one standing.
6. **Cartouches (cartridges).** Each game is a cartridge (its cover as the label) in a rack. Touching one slides it into
   a console slot that then shows the game's name, playtime, **Jouer** and **Fiche** (sheet). The cartridge never
   launches the game on its own *(my call: avoids launching by accident)*. Standing: rack above, console at the bottom.
7. **Horizon.** A planet's curve along the bottom, the games as satellites on an orbit above it. Swipe or the arrows move
   along the orbit; the satellite at the zenith is selected, larger, with its name; a **Jouer** button sits at a fixed
   place under it. Touching another satellite brings it to the zenith; touching the selected one opens the sheet.
   Standing: same idea turned for a tall screen (left to the builder), Jouer still at a fixed place.
8. **Lunes (moons).** As validated in the last mockup (`edgeplay_lunes_v3_orbite`):
   - Centre: the selected game (first of the list at start), big, with its name. Touching it opens the sheet.
   - **One orbit** around it; every moon the same size, its name on one line under it on a dark plate, cut with "…" when
     too long. Moon art: the game's hero cropped to a circle, else the cover, else the letter tile *(my call)*.
   - **No overlap, ever**: the number of places K on the orbit is computed from the real screen size so that K moons
     evenly spaced along the orbit (moon + name plate + margin) never touch each other nor the centre **at any rotation
     phase**. Lying, the centre sits inside the orbit; standing, the centre goes to the top and the orbit below it.
   - Geometry, as in the mockup: the orbit is an **ellipse filling the free area** (lying: the whole Edge below the top
     bar, centre inside; standing: the area under the centre). Moons are placed by **arc length**, not angle. Moon
     diameter = 64 px on the device at least, larger when the screen allows (builder's formula); the name plate is one
     line, as wide as the plate's max width. **No overlap wins over everything**: if fewer than 3 places fit, the moons
     shrink toward the 64 px floor, and as a last resort the view shows the list layout (only plausible on a tiny
     widget size, not on the Xeneon).
   - Up to K-1 other games: they all sit on the orbit (closed ring), **spread evenly** over it (spacing = orbit length /
     their number), and the ring still turns. More: the orbit becomes a **conveyor** with a
     **gate** at the bottom; games come in and leave through it, fading, and the whole library loops. The spacing is
     exactly orbit length / K, so the gap across the gate equals the normal gap.
   - **Turning**: drag along the orbit (the moons follow the finger); on release it keeps going with momentum, slows,
     then settles on a place. Rotate buttons as well (one place per press). Mouse wheel turns it too.
   - Touching a moon swaps it with the centre game; nothing else moves.
   - A thin ring around the centre shows how far through the library the orbit is.
   - Lite or animations off: no momentum, no glide: it follows the finger and settles at once.

### Settings page (Réglages)

- Opened by the gear; a back button returns to the library in the chosen view.
- **Vue** section, two groups, **Classiques** and **Créatives**, one card per view: a still illustration (inline SVG drawn
  for each view, in EdgePlay's colours, not the user's covers), the view's name, one line on what it is. The active card
  is marked. Touching a card saves at once (`options {view}`), the page stays open.
- **Affichage** section: **Animations** switch. When Lite mode is on, the switch shows that Lite already turns motion
  off.
- Lying: the two groups side by side or in one row of eight cards; standing: one column. Cards ≥ 64 px touch targets.

### Animations

All short (≤ 400 ms), one-shot, on `transform` / `opacity` only, off when Animations is off **or** Lite is on (the
existing `ep-calm` class, extended to "animations off").
- Switching view: the new view fades and slides in.
- Opening the library: covers arrive with a short stagger, once.
- Opening a sheet: it rises from the bottom *(my call: simpler than growing out of the touched game)*.
- Carousel, Horizon, Lunes: movement between places glides; Lunes keeps momentum after a swipe.
- Cartridges: the cartridge slides into the slot.
- A pressed game dips slightly (feedback, kept even when calm, as it shows a state change).

## Testing

- Unit tests (`node --test`, pure functions): options parsing and the `options` action; the Lunes geometry (for screen
  sizes 360–2560 both ways and 1–200 games: K ≥ 3, and no two moon rectangles nor a moon and the centre intersect at 24
  sampled phases); the conveyor mapping (offset → which games sit where; no game twice on screen; gap across the gate);
  header art lookup.
- On the device: each view lying and standing, with few (2–3) and many (40+) games, Lite on and off.

## Left to the builder

- Exact layouts, sizes, colours and illustrations within EdgePlay's existing look.
- Durations and curves within the rules above; momentum friction.
- Horizon standing.
- How Carousel and Horizon behave with 1–2 games (a sensible degenerate layout).
- Whether the gate and the progress ring show when every game fits on the orbit.
