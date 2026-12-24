# Design

How Raidtech Edge looks and why, so a new screen, Edge or island fits with the rest. The source of truth is the CSS:
[`apps/widget/src/styles.css`](../apps/widget/src/styles.css) for the shell, the control panel and the shared pieces, and
one CSS file per module next to its view. When this page and the code disagree, fix one of them in the same change
(see [Keeping this page true](#keeping-this-page-true)).

## The idea

A quiet, dark instrument panel that sits under the main monitor. It is looked at in passing and touched with a finger,
often in the middle of a game. So:

- **Calm first.** Nothing pulses, glows or bounces to get attention. Color and motion are kept for what changed or
  what is live.
- **Made for the finger.** Targets are large (52 px and up), pressed things shrink a little, nothing depends on hover.
- **Made for the screen.** The XENEON EDGE is 2560 × 720 (or 720 × 2560 mounted upright), shown inside iCUE or in the
  hub's own window. Layouts follow the slot's size with container queries, not the window's.
- **One accent.** Violet by default, or whatever color the user sets in iCUE. Everything else is grays drawn from the
  text and background colors.
- **Edges bring their own color, the shell doesn't.** An Edge's icon, its tile and its island's time bar use the Edge's
  brand color. The shell around them stays neutral.

## Defaults, skins and Edges

The rules on this page are for **what ships by default**: the shell, the control panel, the Store, the shared pieces
and the islands' default look. They keep the base calm and consistent.

**Skins** (the styles of the Store's Styles tab, `kind: "cosmetic"`) and **Edges** inside their own views are free to look different, their
own way and as special as they like: glows, glass and blur, gradients, color, looping effects, their own type. The user
chose them, so they may break the rules here on purpose. Three things still hold, because they are about use, not
looks:

- **Lite mode**: heavy or looping effects calm down under `html.lite` (blur off, loops played once).
- **The finger**: touch targets stay as large as the default ones.
- **Reading**: text that must be read keeps enough contrast.

A skin only styles under its own `[data-skin~="<id>"]` and never changes what the islands contain or how they behave.

### Wearing several

Since hub 0.16.23 the user wears one skin per **slot** at once, and any shape, material and effect must look right
together. They do because each slot owns its own elements and properties, and hands the rest to the others through
variables (hub 0.16.24+):

| Slot | Owns | Gives the others | Never touches | Example |
| --- | --- | --- | --- | --- |
| `shape` | The host's place (`top`…), the bar's layout, silhouette (`box-shadow`, `filter`) and ornaments (`.hisl-bar::before/::after`) | `--isl-bar-radius`, `--isl-part-radius`: every layer follows them | The fill: it paints with `var(--isl-black)` / `var(--isl-surface)`; the islands and their layers | Notch |
| `material` | The surface and light as variables (`--isl-black`, `--isl-surface`, `--isl-lift`, `--isl-drop`, `--isl-edge`, `--isl-art-filter`), the bar's `backdrop-filter`, each island's fill (`.hisl` background) and rim (`.hisl::after`), colours inside | The surface, through those variables | The bar's place and outline, `.hisl-fx` | Liquid glass, Edge tint |
| `effect` | Its own layer, `.hisl-fx` (beside each island, outside its clip, so a glow can spill), and what moves inside (faces, equalizer, rails) | — | The surface, the outlines, the bar's and islands' boxes | Sound aura |

Each island stacks, bottom to top: its fill (`.hisl`), the Edge's picture (`.hisl-backdrop`, filtered by
`--isl-art-filter`, dimmed with `--isl-surface`, faded out on both sides), its rim (`.hisl::after`: tones and a
material's ring), its content, then the effect layer (`.hisl-fx`). Stylesheets load shape, material, effect: on a tie
the later slot wins (the speaking face's ring, say).

The catalogue's check enforces this per rule (raidtech-edge-modules `tools/catalog.mjs`). A style that truly cannot keep
to its slot declares what it breaks: `"conflicts": ["slot:material"]` lets it draw where the material does, and
wearing it takes the material off. `"conflicts": ["<id>"]` does the same for one style.

### What a skin can hook onto

Skins are CSS only. The islands' host gives them (hub 0.16.20+):

| Hook | On | What |
| --- | --- | --- |
| `data-skin="<id> <id>…"` | `.hisl-host` | The skins worn, space-separated (the island setting `skins`; match with `~=`); absent for the default look |
| `--isl-black`, `--isl-surface` | `.hisl`, `.hisl-bar`, `.hisl-dots` | The surface: as a background (may be a gradient) and as one solid colour (#000 by default) |
| `--isl-lift`, `--isl-drop`, `--isl-edge` | same | The top light, the shadow, the hairline around the bar |
| `--isl-bar-radius`, `--isl-part-radius` | `.hisl-host` | The bar's outline and each island's inside it (999px by default) |
| `--isl-art-filter` | `.hisl-host` | How an Edge's picture shows through the surface (`none` by default) |
| `.hisl-bar` | the bar | The one bar holding every island |
| `.hisl-slot[data-view]` | each island's place | `full` or `slim` (compact while it shares the bar); also carries `data-edge`, `data-speaking`, `--isl-tint`, `--isl-level` |
| `.hisl-fx` | in each `.hisl-slot` | The effect layer, over the island, unclipped, empty by default |
| `.hisl[data-edge]` | each island | The Edge it belongs to (`discord`, `edgeplay`…); also on each `.hisl-dot` |
| `.hisl::after` | each island | Its rim, over its picture |
| `.hisl-backdrop` | an island with a picture | An Edge's picture behind it (EdgeStart's game art) |
| `--isl-tint` | each island and dot | The Edge's color |
| `--isl-level`, `[data-speaking]` | each island and its slot | Someone in its faces is speaking: 1 or 0 for now, a level later |
| `html.lite`, `.hisl-host.calm` | page, host | Lite mode / animations off: calm the skin down |

## Color

Three base colors, all of which iCUE can override (`textColor`, `accentColor`, `backgroundColor` in
[`icue.ts`](../apps/widget/src/icue.ts)). Everything else is mixed from them, so a user's theme carries through.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0b0d12` | Page background |
| `--text` | `#e8ecf4` | Text, icons on surfaces |
| `--accent` | `#7c5cff` | Selection, primary button, progress, focus ring |
| `--surface` | text 6 % on bg | Cards, dock, inputs |
| `--surface-2` | text 11 % on bg | Buttons on a card, sheets, pills' track |
| `--muted` | text 55 % on bg | Secondary text, idle icons, section titles |
| `--line` | text 10 %, see-through | Hairlines and 1 px borders |

Rules:

- **Never write the violet by hand.** Use `var(--accent)` or a `color-mix` of it, so the iCUE color wins.
- **The selection** (dock button, segmented choice, switch on, the styles worn and the filter in the Store's Styles) is always the same recipe: the accent at 28 % as the
  fill, an inset 1 px hairline of the accent at 60 %, the text in `--text`. Don't invent a second "selected" look.
- **Solid accent** is for the one primary action of a view (Update, Done, Install) with white text, and for progress.
- **Accent as text** on gray: lift it toward the text so it reads, `color-mix(in srgb, var(--accent) 65%, var(--text))`.
- **On black or on artwork**, lighten a color with white the same way: the islands use the Edge's color at 55 % with
  white, Media builds `--media-accent` from the artwork's color.
- **Status colors** (fixed, not themed): green `#22c55e` live / connected, amber `#f59e0b` connecting, red `#ef4444`
  error / alert (`#f87171` for a destructive button's text, `#fca5a5` for a red line of text on dark), gold `#facc15`
  favorites. Discord's own colors (`#5865f2`, `#23a55a`) only inside Discord things. The islands use the same green
  and red (`--isl-green`, `--isl-red`), the green lifted with white (`--isl-green-hi`) where it is thin on black.
  On the islands, green says someone or something is live (a speaker's ring, the live, join and ring tones, the live
  dot) and red says danger (hang up, deafened, a downed raid, a fresh dot's mark), nothing else: a count is white with
  black figures, a pressed switch (a muted mic) is white with a black icon, and the ring around a picture
  (`leading.ring`) is the Edge's color like its time bar (all since 0.16.28).
- No gradients on the shell. Gradients belong to tiles (an app's or an Edge's color, light to dark at 160°) and to the
  islands' black.

## Type

- Font: `Segoe UI Variable Display`, then Segoe UI, Inter, system-ui. Monospace: Cascadia Code, Consolas.
- **Weights: 500 and 600.** 500 for titles inside cards, row labels, buttons and the clock; 600 for a view's title
  and a few short labels that must hold on color (dock time, Done). 700 only for letters inside small round shapes
  (avatars, a tile's letter, a count). No 300, no 800 except the island's +/−.
- Sizes are fluid: `clamp(min, n·cqmin or cqh, max)`. Common steps:
  - view title `clamp(22px, 6cqmin, 40px)`
  - row label `clamp(16px, 3.2cqmin, 21px)`
  - body / buttons `clamp(15px, 3cqmin, 20px)`
  - secondary `clamp(13px, 2.6cqmin, 17px)`
- Figures that change (time, percentages, counts) use `font-variant-numeric: tabular-nums`.
- **Sentence case** everywhere ("Turn on Edge Island"). No uppercase tracked labels: section titles are `--muted`,
  500, at the secondary size (the Apps page's group titles since 0.16.26).

## Space and shape

- **4 px grid.** Gaps and paddings are multiples of 4 (8, 12, 16, 20, 24). Fluid values are rounded to it where the
  browser can: `round(clamp(…), 4px)` inside `@supports (width: round(1.5px, 1px))`.
- **Whole pixels.** The dock and its buttons are rounded to the pixel (`round(down, …, 1px)`), and the dock's edge is
  an inset shadow rather than a border, so thin icon strokes stay sharp.
- Shared sizes: `--pad` (outer padding, 12–28 px), `--dock` (dock width, 64–120 px), `--radius` 22 px.
- Radii, from big to small:
  - 22 px (`--radius`) sheets, pickers, tiles on the Apps page
  - 16 px cards (home cards, control panel cards)
  - 18 px dock buttons
  - 12 px buttons and small square icon buttons
  - 26 % of the side for app and Edge icons (squircle-like)
  - 999 px pills: segmented choices, switches, islands, chips
  - 50 % round buttons (close) and dots
- **No boxes in boxes.** A list on a card is rows split by hairlines (`.cp-row + .cp-row { border-top: 1px solid
  var(--line) }`), not a card per row.

## Depth

- Surfaces are flat. Elevation comes from `--surface` / `--surface-2`, plus a 1 px `--line` border where two grays
  meet.
- Shadows are **neutral black**, never colored: `0 12px 30px rgb(0 0 0 / 0.5)` for something lifted (a dragged
  item, a picker), smaller for icons. No colored glows (Edge tiles lost theirs in 0.16.11, the hub dot in 0.16.15, the
  islands' live, ringing and time-bar halos in 0.16.19): a tone is a 1–1.5 px ring, nothing more.
- Overlays dim what is under them: `rgb(0 0 0 / 0.35)` for edit mode, `0.55` for a modal picker, or
  `color-mix(in srgb, var(--bg) 70%, transparent)` for a sheet over an app.
- Backdrop blur only where it earns it (the rearrange keys, Media's artwork) and always off in Lite mode.

## Icons

- **Interface icons**: inline SVG on a 24 px grid, stroke 1.8, round caps and joins, `currentColor`
  ([`icons.tsx`](../apps/widget/src/icons.tsx)). Idle in `--muted`, active in `--text`. No icon font, no emoji.
- **Built-in modules** have two forms from the same shapes ([`builtinArt.tsx`](../apps/widget/src/modules/builtinArt.tsx)):
  - *art*, for tiles (Edges app, Store): a flat square of the module's color (26 radius on 120), a dark ink object
    (`#151A2C`) with a hard shadow 5 px below in the tile's shade, one bright detail in a light tint;
  - *mono*, for the dock and home cards: the object in `currentColor`, its shadow at 35 %, the detail cut out.
    Each viewBox frames its object so every icon reads at the same optical size.
  - Colors in use: Home `#3E7BE0`, Edges `#6E56E8`, Apps `#EE7A45`, Media `#D9467A`, System `#1FA88F`,
    Store `#45A866`. A new built-in gets its own hue, not one of these.
- **Edges from the Store** ship a full-color `icon.svg` in that same style (flat colored tile, dark object with its hard
  shadow, one bright detail) and a mono version for the dock, shadow included (EdgeCord and EdgeStart are the
  references). EdgeFin's tile is a gradient, violet to blue, because those are Jellyfin's colors and what ties the
  Edge to it; the object, its shadow and the bright detail follow the rule.
- **Home cards** show the mono icons in `--accent`.
- **Apps page tiles** take their color from the app's own icon ([`iconColor.ts`](../apps/widget/src/iconColor.ts)):
  the most vivid color, lifted if it is too dark to show. It lives in the fill only; the tile's edge is a `--line`
  hairline. A launched tile gets a still 1.5 px ring of that color lifted with white, no halo. Both groups
  (favorites, other apps) share the width of the fuller row and are centered on the stage, titles over the tiles.
  The **Add apps** sheet fills the screen (minus `--pad`), so a PC's whole Start menu spreads across the Xeneon
  instead of scrolling in a small window; its close is the 52 px round close.

## Components

Reuse these before making a new one. Class names are in `styles.css` unless noted.

| Piece | Look | Where |
| --- | --- | --- |
| Dock | Surface column (row when upright) with the shell's icons; selection recipe on the active one; time + hub dot at the foot | `.dock`, `.dock-btn`, `.dock-foot` |
| Card | `--surface`, 16 px radius, muted 500 title | `.cp-card`, `.module-card` |
| Button | `--surface-2`, 12 px radius, weight 500; `.primary` = solid accent, white | `.hub-panel-btn`, `.launcher-btn` |
| Round close | `--surface` circle, icon at 45 % | `.hub-panel-close`, `.dock-picker-close` |
| Segmented choice | Pill track in `--surface-2`, 4 px padding, selection recipe on the chosen one | `.hub-seg` (same as Store tabs, Edges filters) |
| Switch | 96 × 56 pill, 44 px knob; on = selection recipe, knob in `--text`; slides in 160 ms, no bounce | `.cp-switch` |
| Setting row | Label 500 + muted line under it, control on the right, hairline between rows | `.cp-row` |
| Sheet | `--surface-2`, `--radius`, list of 12 px-radius rows with a muted icon; `.accent` / `.danger` rows | `.edge-sheet` (edges.css) |
| Bar slider | Whole bar is the target, fills in the accent, label and value inside in white | `.slider.bar` |
| Ring | 10 px stroke, `--surface-2` track, accent value, round cap | `.ring` |
| Alert dot | Red dot with a ring of the surface it sits on; with an icon when it says what (mic cut) | `.alert-dot` |
| Toast | `--surface-2`, 14 px radius, bottom right; red border for an error | `.toast` |
| Aside strip | While the hub's window steps aside for another program (hub 0.16.31+): a 24 px strip on the dock's side (left, at the bottom upright), see-through (0.16.32+; it still takes the touch), with only a 6 px grip showing in the middle, white at 59 %, up to 96 px long; a swipe of 48 px toward the middle brings the window back, a tap does nothing. Native, not CSS | `AsideStrip` in [`EdgeScreen.cs`](../apps/hub/src/screen/EdgeScreen.cs) |
| Drop zone | While a window is dragged near the Xeneon (hub 0.16.34+, an Edge with drag and drop): the whole screen dimmed (black at 55 %) with a rounded 2 px outline 1/36 of its short side in, and one line of text in Segoe UI Semibold; black at 70 %, a 4 px accent outline and an accent fill at 28 % once the mouse is over it. The same zone says for 3.5 s why a window was refused. No motion. Native, not CSS | `DropZone` in [`WindowPlacer.cs`](../apps/hub/src/screen/WindowPlacer.cs) |
| Edge Island | Black pill (`#0c0c0f` → `#000`), light 1 px top edge, two-layer shadow; two text roles, white (title 600, clock 500 at the title's size in both formats) and `--isl-text-2` (72 %); buttons and icon wells in `--isl-chip`, initials and "+N" on `--isl-chip-solid`, icons at 60 % with a 1.8 stroke; a 10 % hairline between islands in the bar; a button to hold wears a thin ring of its own color; the Edge's color only on its time bar, its picture's ring and the still ring of a fresh dot; tones (live, join, danger) as a thin ring | [`islands/islands.css`](../apps/widget/src/islands/islands.css) |

Edges have their own look inside their view (RaiderFlare's game art, EdgeStart's cartridges, DiverLink dressed like the game's menus: hard edges, Bahnschrift capitals, striped war bars, EdgeFin's dark room where only the film's picture gives light), as free as they like
(see [Defaults, skins and Edges](#defaults-skins-and-edges)). Their islands are drawn by the hub
([MODULES.md](MODULES.md)), so they wear the default look or the skins the user chose. A picture behind an island (`backdrop`) is a glow behind
its picture and title: faded in from the left and out to the right (never a pill of its own inside the bar, wherever
the island sits), dimmed with the bar's surface rather than black, under the island's rim.

Every state of the islands (each Edge, add-on, setting and style, alone and together) is drawn by the real code in
[`tools/island-lab`](../tools/island-lab/README.md): an interactive page and a contact sheet. Check a change to the
islands there, before and after.

## Motion

- Short and soft: 100–200 ms for presses and state changes, 150–250 ms for a view or sheet coming in.
- The panel curve: `cubic-bezier(0.2, 0, 0, 1)` (`--cp-ease`).
- Views and sheets enter with `enter`: fade in from 6 px lower. Backdrops fade in.
- Press: `scale(0.94–0.97)` on `:active`.
- **No looping attention**: no pulsing badges, breathing buttons or shimmer. A loop is allowed only while something is
  live or in progress (a spinner, a speaker ring, edit mode's wiggle, an incoming call). Something new waiting (an
  island's dot) is marked still, not blinking.
- **Springs** (overshoot curves like `cubic-bezier(0.3, 1.6, 0.6, 1)`) only for something small appearing: an alert
  dot popping in, an island dropping in, a rearrange key. Never on controls (switches, buttons) and never on things
  that move sideways (islands glide on `cubic-bezier(0.25, 1, 0.5, 1)`). Tiles that change place while rearranging
  (Apps, Edges) take the same glide, 340 ms: they stop on their place, never past it.
- **No blur in motion.** Islands come, morph and go with scale and opacity only (their entries had a 2–10 px blur
  until 0.16.27): blur is soft and costly on the Xeneon. Only streamer mode blurs, and it is still. A speaker's face
  is marked by its ring, not made bigger (it covered its neighbors). Loops that play together share a beat (the
  incoming call's light and its Answer pulse, 1.6 s).
- **Lite mode** ([`lite.css`](../apps/widget/src/lite.css)) plays every loop once, drops backdrop blur and Media's
  blurred artwork. What says "still working" keeps looping. New looping or heavy effects must behave under
  `html.lite`.

## Layout

- The shell is a dock and a stage. Wide slot: dock on the left. Upright (`aspect-ratio < 1`): dock at the bottom,
  buttons shrinking when there are many.
- Use container queries on the slot (`cqmin`, `cqh`, `@container (width >= 1000px)`), never media queries: the widget
  runs in iCUE slots of many sizes.
- On the long Xeneon, spread across the width rather than scroll down (the control panel's two columns, home's clock
  next to the apps). Small slots fall back to one column or to the essential (home shows only the clock).
- A view's top row leaves the islands room where it can: upright, home's clock and the Edges app's title and buttons
  start 96 px down (they span the narrow width, so the islands had nowhere to go and hid: Home until 0.16.27, the Edges
  app with two Edges or more until 0.16.28).
- Rows of tiles are balanced (4 + 4, not 7 + 1) and centered.
- What scrolls has `overscroll-behavior: contain`; nothing rubber-bands.

## Words on screen

- Short lines without a trailing period ("Lighter on the graphics card").
- Name things as the user sees them: "Raidtech Edge Hub" for the PC app, "Raidtech Edge" for the interface, "Edges"
  for the extra modules, "Xeneon" for the screen.
- English and French are both first-class ([`i18n.ts`](../apps/widget/src/i18n.ts)); check that the French, usually
  longer, still fits.

## Focus and accessibility

- Buttons get a 2 px accent outline, 2 px offset, on `:focus-visible`.
- Icons are `aria-hidden`; the button carries the label.
- Contrast: secondary text is `--muted` (55 %), never lower for anything that must be read.

## Keeping this page true

Update this page in the same commit as any change to a token, a shared component, the icon style, the motion rules or
a status color. If a change goes against a rule here on purpose, change the rule and say why in the commit, rather than
leaving an exception nobody knows about.
