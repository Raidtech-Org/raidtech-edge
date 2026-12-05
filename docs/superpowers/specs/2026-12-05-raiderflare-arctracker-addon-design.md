# FlareSync (RaiderFlare add-on for ArcTracker), and add-on modules — design

Date: 2026-12-05. Status: draft, waiting for the user's review. Name: **FlareSync** (user's pick), module id
**`flaresync`** (fixed: data folder, Store entry and URLs depend on it). No app named FlareSync turned up in a web search.
Its tab in RaiderFlare is labelled **"Progression"** / "Progress" *(Claude's call)*.

## Why

The user plays ARC Raiders with **ArcTracker** (arctracker.io): its Windows app, **ARC Tracker Link** (reads the
ARC Raiders account and syncs it to arctracker.io) and its **overlay** (reads the screen while playing). Everything the
user tracks lives in their ArcTracker account. They want to see that account on the Xeneon, inside **RaiderFlare**
(module `arc-raiders`), as a third tab next to **Raid** and **Map conditions**.

Two things the user decided:

- **No tracking system of our own.** A local raid journal (from the game pipe) was rejected: it would never be in sync
  with ArcTracker. ArcTracker is the only source of truth; we only display it.
- **A separate download**, an add-on to RaiderFlare from the Store, not a built-in tab of RaiderFlare. No add-on
  mechanism exists today (every Store module is a full Edge with its own dock button), so this design adds one.

Style: the user asked for **ArcTracker's look** (colors, cards, chips), which the content of the tab follows.

## Goals (first version)

### A. Add-on modules (hub, Edge interface, Store)

1. A module's `module.json` may declare **`"addonOf": "<module id>"`** (here `"arc-raiders"`). Such a module:
   - has **no dock button, no home card, no tile** of its own in the Edges app;
   - is shown in the **Store** on its parent's sheet, under "Add-ons" / "Modules complémentaires", and can only be
     installed once the parent is installed (button greyed with "Requires RaiderFlare" otherwise);
   - is **uninstalled with its parent**;
   - keeps the normal life of a module otherwise: its `hub.js` runs in the hub (own id, own data folder
     `modules-data\<id>`, own requests and state), its `view.js` and `view.css` load on the Edge.
2. The Edge SDK gets **`window.RaidtechEdge.registerAddon(def)`**, with
   `def = { id, parent, tab: { id, label: () => string }, View, onEvent? }` (exact shape left to the builder). The
   parent Edge reads the add-ons registered for it (a hook such as `useAddons("arc-raiders")`) and shows **one tab per
   add-on** after its own tabs.
3. The parent gives its add-on tabs what they need to sit in its frame: the **top bar** (tabs, right-hand status) and
   the **hints bar** (bottom buttons) are the parent's; the add-on fills the page between them and can pass its own
   hints and right-hand text. RaiderFlare also passes **`inRaid`** (so the add-on can refresh when a match ends).
4. `MODULE_SDK` stays 1 if possible (new optional field, new optional function); hubs that don't know `addonOf` must
   not show the add-on as a broken Edge: the add-on's `minHub` is set to the hub version that ships this, and the
   catalogue hides add-ons from older hubs if it can (builder's call how).
5. RaiderFlare gets a new version that shows add-on tabs; its `minHub` rises to the same hub version.
6. *(Claude's call)* The manifest also carries **`"addonOfMin": "<parent version>"`** (here the RaiderFlare version
   that shows add-on tabs). The Store greys the add-on's Install button with "Update RaiderFlare" while the installed
   parent is older, rather than updating the parent by itself or installing an add-on that would stay invisible.
7. *(Claude's call)* Hub modules cannot talk to each other (`ModuleContext` has log, dir, broadcast, clientCount
   only), and the game pipe takes one client (RaiderFlare's). The **end-of-match signal** therefore goes through the
   Edge: the add-on's `view.js` is loaded at start whether its tab is shown or not, watches RaiderFlare's raid state
   through the shared hub connection, and asks its own hub side to refresh when a match ends. It only works while the
   Edge interface is connected, which is the normal case; the 10-minute refresh covers the rest. No hub-side
   module-to-module channel in this version.

### B. The add-on: the user's ArcTracker account in RaiderFlare

**Data source: ArcTracker's official API** (https://arctracker.io/developers), read 2026-12-05.

- Public, no key: `GET /api/items` (996 items: multilingual names incl. `fr`, `rarity`, `value` = sell price,
  `recyclesInto`, `salvagesInto`, `stackSize`, image on `cdn.arctracker.io`), `/api/quests`, `/api/hideout`
  (`hideoutModules.<id>.levels[].requirementItemIds`), `/api/projects?season=`.
- User data, two headers on every call: `X-App-Key: arc_k1_…` (an app registered on ArcTracker's Developer
  Dashboard) and `Authorization: Bearer arc_u1_…` (the user's personal key, Settings → Developer access, with scopes):
  `/api/v2/user/profile`, `/stash` (paged, `per_page` max 500), `/loadout`, `/quests`, `/hideout`, `/projects`,
  `/rounds` (raids: outcome, kills, damage, score, loot; filters by map, date, outcome), `/blueprints`.
- Envelope `{ data, meta }`, errors `{ error: { code, message } }`; 401 bad key, 403 missing scope or app suspended,
  429 rate limited; **500 requests per hour per app**; `X-RateLimit-*` headers.

**One app per user** (decided): each user registers their own app on ArcTracker (open to any account, active at once,
form = name, description, data usage, optional URL, contact email) and creates their personal key, then gives both
to the add-on. So no key ships in this public repo, and each user has their own 500 requests/hour. Same model as
EdgeCord (each user creates their own Discord app).

**Freshness**: the API returns what the ArcTracker account holds. It is only as fresh as the last sync from the game
(ARC Tracker Link "Sync now", the overlay while playing, or automatic sync every 15 min for ArcTracker subscribers).
The add-on always shows **"synced X ago"** (from the data, not from our own fetch time, if the API gives it; else our
fetch time, labelled as such).

**Pages of the tab** (sub-pages chosen with a segmented control, like the app's tabs), picked by the user from a full
tour of the ArcTracker app:

1. **Home** — like the app's home: level and XP of the last raid; four counters (Ready to hand in, Quests in
   progress, Still to find "35 · over 5 items", Stash "352/352" with its value); **Last raid** card (map, outcome,
   profit, value brought back, XP); **Workshop** levels per station.
2. **Needed items** — what quests, workshop upgrades and projects still ask for, minus what the stash (and loadout)
   holds: item image with rarity stripe, name, "0 / 20 owned" with a bar, chips saying why ("Quest · Grain de sable
   ×1", "Workshop · Gunsmith 3 ×4"). Filters: All / Quests / Workshop / Projects. Sort: soonest needed, most to find,
   name, rarity. A collapsed "Fully owned" section.
3. **Sell or recycle** — every stash item that nothing needs, with the verdict and its reason, like the app:
   "Sell · sells for 5 500; its materials are worth 2 750" and the stack's total value; needed items say "Keep ·
   needed for …". Rule: needed → Keep; else sell price ≥ value of what it recycles into → Sell; else Recycle.
   A search field on the Edge's touch keyboard if one exists, else category chips.
4. **Quests** — Ready to hand in, In progress (trader, map, steps done/total, XP reward, steps and rewards when
   expanded), and the count of completed quests.
5. **Raids** — summary (total profit, average profit, raids per map) and the recent raids list (map, date, duration,
   outcome chip "Extracted" / "Knocked out by …" / "Dead", profit, XP, kills). Touching a raid opens its detail
   (outcome banner, loot, combat stats) as far as `/rounds` provides it.

**Progress pop-ups**: when a refresh brings a change (quest step done, quest ready to hand in, workshop level, new
raid synced), the add-on shows a short pop-up **in the Edge Island, wherever the user is on the Edge** *(Claude's
call; the user did not pick between this and "only while RaiderFlare is open")*: syncs land right after a raid, when
the user is often on another screen. So `registerAddon` gets an optional `Island` like a module's; RaiderFlare's own
raid island always wins over it. This stands in for the overlay's in-game notifications.

**Refresh**: the hub side refreshes every **10 minutes** while the hub runs, when the tab is opened (if the data is
older than 2 minutes), on the **Refresh** button, and **after a match ends** (RaiderFlare's `inRaid` goes from true
to false: retry a few times over ~5 minutes until a new round shows up). Public data (items, quests, hideout, projects)
is cached on disk and fetched again once a day. A full refresh is about 8 requests: ~50/hour at most, well under 500.
A 429 backs off until `X-RateLimit-Reset`.

**Images**: item images come from `cdn.arctracker.io`; the hub fetches and caches them and serves them to the Edge
(as RaiderFlare does for Embark's and MetaForge's icons), so the Edge never calls a third-party host.

**Setup** (keys): until both keys are set, the tab shows a setup page explaining the two steps with the exact menu
names (ArcTracker → Settings → Developer access → "Create an API key", with the scopes to tick; Developer apps →
"Register app") and a button **"Enter my keys"** that makes the hub open `modules-data\flaresync\keys.json` in Notepad on
the PC (hub reloads it when saved, as EdgeCord's `discord.json`). Keys never reach the Edge. A 401/403 shows which key
or which missing scope is the problem.

**Look**: the top bar and hints bar stay RaiderFlare's (same frame as the other tabs). The page itself follows the
ArcTracker app: near-black background (~`#111`), cards ~`#1a1b1e` with a thin border and small radius, amber accent
(active segment, XP, points), green for Sell / Extracted / profit, red for missing / Dead / loss, bold condensed
capitals for titles, pill chips with counters, rarity stripe under item images. No ArcTracker logo or wordmark as our
title; the credit line says "Data: ArcTracker · unofficial add-on, not affiliated with ArcTracker or Embark Studios".
Text in English and French like the rest (item names from the API's `fr`/`en`).

## Non-goals (first version)

- Anything the documented API does not give: **tracked items** ("Suivis"), **research** progress and points,
  **where to look** (best maps, containers, enemies), map pins, the item under the mouse in game.
- **Projects** page and the **full stash grid / Arsenal**: data is there, left for a second version (smaller value on a
  720 px high touch strip).
- Writing to ArcTracker (marking quests done, tracking items): the API is read-only.
- Our own tracking or raid journal from the game pipe.
- Map events: already RaiderFlare's Map conditions tab.
- Add-ons for other Edges: the mechanism is generic, but only RaiderFlare shows add-on tabs for now.

## Anti-goals

- Shipping any ArcTracker key in the repo or the exe.
- Reading the ARC Raiders account ourselves (game sign-in token, Embark's private backend) or the screen.
- The add-on looking like an official ArcTracker product.
- Using more than a small share of the 500 requests/hour of the user's app.

## Approaches considered

1. **Add-on mechanism (picked by the user).** `addonOf` in the manifest, `registerAddon` on the Edge, Store support;
   RaiderFlare shows add-on tabs. Costs a hub release and a RaiderFlare release; reusable for other Edges.
2. **Built-in tab of RaiderFlare, off by default.** Much less work, no hub change, but nothing to download separately
   and ArcTracker code ships to every RaiderFlare user. Rejected: the user wants a separate download.
3. **A separate Edge.** Rejected by the user: it must live inside RaiderFlare.

Data source alternatives (before the approach): our own raid journal from the pipe (rejected: not in sync with
ArcTracker), reading the account like ARC Tracker Link (rejected: Embark's private API and the user's game token),
screen reading like the overlay (rejected: heavy and fragile).

## Constraints

- Monorepo builds modules with `modules/build.mjs` (imports of the interface mapped onto `window.RaidtechEdge.libs`);
  the catalogue the hub reads is the `raidtech-edge-modules` repo (URL hard-coded in shipped hubs, never rename it).
- Screen: Xeneon Edge strip, 2560×720, touch. Lite mode and the "animations" setting of RaiderFlare apply to the tab.
- Releases: hub + RaiderFlare + add-on published together; RaiderFlare's own repo (raidoudou/raiderflare) gets the
  changelog; release notes in English.
- Other sessions edit this checkout: build releases from a clean worktree.

## Left to the builder

- Exact shape of `registerAddon`, the parent hook, and how the parent passes its frame (props vs. render props).
- How the Store hides add-ons from hubs that predate `addonOf`.
- Whether `/rounds` gives profit and XP per raid (the app shows them); if not, show what it gives and say so.
- Checked 2026-12-05: `/api/quests` (138 quests) gives per quest `requiredItemIds[]` (`itemId`, `quantity`,
  `questItem: true` for items found only in that quest), `objectives[]` (multilingual), `trader`, `map[]`, `xp`,
  `rewardItemIds[]`, `previousQuestIds`/`nextQuestIds`. Needed items for quests come from `requiredItemIds` of the
  quests not yet completed; whether `questItem` ones are listed is the builder's call (ArcTracker lists them).
- Layout of each page on 2560×720 (horizontal cards rather than the app's vertical scroll).
