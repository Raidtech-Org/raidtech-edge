# Raidtech Edge

## Keep the docs up to date

The docs live in `README.md` and `docs/`. Any change that makes one of them wrong updates it **in the same commit**,
not later. Before committing, check which pages the change touches:

| Change | Page to update |
| --- | --- |
| Colors, type, spacing, radii, icons, motion, a shared component, the islands' look | `docs/DESIGN.md` |
| Hub, window on the Xeneon, WebSocket, protocol, update flow | `docs/ARCHITECTURE.md` |
| Module contract, `HubModule`, widget module API, `useIsland`, manifests | `docs/MODULES.md` |
| Media players, linking YouTube Music / Spotify | `docs/PLAYERS.md` |
| EdgeCord / Discord setup | `docs/DISCORD.md` |
| A feature shipped or planned | `docs/ROADMAP.md` |
| Anything a user sees: features, install, Edges list, screenshots | `README.md` |
| An Edge's or add-on's island, `IslandSpec`, island settings, a view that hides the islands | `tools/island-lab` (its `README.md`, "Keeping it current") |

### Edge pages and the catalogue

Each Store Edge also has public pages outside this repository, cloned next to it (`X:\Dev\<repo>`); pull them before
editing. Any change to an Edge (new version, feature, minHub, rename, island, settings, screenshots) updates them in the
same go, without being asked, and they are pushed with the release:

| Edge (module id) | Presentation repo (README, CHANGELOG, assets) | Catalogue page |
| --- | --- | --- |
| EdgeCord (`discord`) | `edgecord` | `raidtech-edge-modules/modules/discord/README.md` |
| RaiderFlare (`arc-raiders`), FlareSync (`flaresync`) | `raiderflare` | `modules/arc-raiders`, `modules/flaresync` |
| EdgeStart (`edgeplay`) | `edgeplay` (GitHub: `raidoudou/edgestart`) | `modules/edgeplay` |
| CockpitSwap (`cockpitswap`) | `cockpitswap` | `modules/cockpitswap` |
| DiverLink (`helldivers`) | `diverlink` | `modules/helldivers` |
| EdgeFin (`jellyfin`), MPV Shim (`jellyfin-mpv`) | `edgefin` | `modules/jellyfin`, `modules/jellyfin-mpv` |
| Captuwured (`captuwured`), not in the Store yet | `captuwured-edge` | `modules/captuwured` (branch `captuwured-1.1.0`) |
| AppSwap (`appswap`, not published yet) | `appswap` (local only until its release) | made with its release |

- **CHANGELOG.md**: one heading per version shipped to the Store (`## 1.4.1 (date)`; in `raiderflare`,
  `## RaiderFlare 1.13.1 and FlareSync 1.8.1 (date)`), from the manifest's `changelog` notes.
- **README.md**: what the Edge does, its island, the hub version in Install (at least `minHub`), screenshots or demo
  when the look changed (made-up content only).
- **Catalogue**: `raidtech-edge-modules/README.md` lists every Edge and its folder; each `modules/<id>/` has a short
  `README.md` pointing to its page.
- **This README**: the Edges table, the islands table, the Store.
- A new Edge: its own presentation repo (banner, logo, GIF + MP4, screenshots, CHANGELOG, LICENSE), a line in `PAGES` of
  `modules/check-pages.mjs` and in the table above. Until it is in the Store its id is also in `UNPUBLISHED` there
  (its catalogue page cannot exist yet); the check asks to remove it once the catalogue has it.

`pnpm docs:check` must pass before a release (hub or Edge) is called done: it checks the changelog headings, the
Install hub version, the catalogue READMEs and this README against `modules/*/module.json`, and that every picture a
README points to exists. It cannot judge the wording, so still reread the pages the change touches.

Before an EdgeCord release, also run `pnpm test:touch` on the built Edge (`tools/touch-test`): it taps the real interface
with a finger's events. A new button in EdgeCord gets its tap there in the same commit.

After a change to the window placement (`apps/hub/src/screen/WindowPlacer.cs`), run `pnpm test:windows`
(`tools/window-test`): it sends real windows it opens itself to the Xeneon and checks that each comes back as it was,
the drag and drop included.

### Pictures: demos, screenshots, banners

A change that alters what a picture on a README shows (a view, a page, the home screen, the dock, an island, a label
or title in it) redoes that picture in the same release, unasked, with `tools/demos` (its `README.md` lists which
change redoes which picture and how): made-up content only, never the real Discord, game, library, music or account.
Check each take on its contact sheet, copy with `copy-to-repos.ps1`, reread the caption and `alt` of each picture
redone, and push it with the release. A pure fix with no visible change redoes nothing.

## Inspections cover every case

An inspection, audit or review of a piece of UI (an `/unslop`, a design check, "inspect X") looks at **every state it
can show**, not one sample: each value of each option, the combinations that change the look, and what every Edge and
add-on can put in it (the Store Edges' code included, from their own repos). For the Edge Island that means every
`IslandSpec` field and tone, full and slim views, the bar with several islands, dots and "+N", top and bottom,
animations on, off and Lite, each style and the styles worn together, and the island of each Edge and add-on in each
of its states.

List the cases first, then show them in two forms, both drawn by the real code (the real components and CSS, fake
content only):

- **Interactive**: one page with a control for every parameter, to try any combination live;
- **Static**: a contact sheet of every case side by side (a page and a PNG), to check at a glance and to compare
  before and after.

The audit cites the cases where each problem shows. For the islands, both live in `tools/island-lab`.

A lab is reused, never rebuilt: start every inspection of its surface from it, and keep it current in the same commit
as the change that needs it (a new Edge or add-on island, a state, an `IslandSpec` field or tone, an island setting, a
view that hides the islands); its `README.md` says what to update for each. `pnpm docs:check` runs
`tools/island-lab/check.mjs`, which fails when the islands' contract or the Edges outgrow it. A surface inspected
without a lab gets one built the same way (real code, fake content, both forms) and kept the same way.

Docs are written in English. A new UI follows `docs/DESIGN.md`; if it has to break a rule there, change the rule in the
same commit and say why.
