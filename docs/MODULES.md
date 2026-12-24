# Writing a module

A module has up to three parts:

1. **Contract** (optional but recommended) in `packages/protocol/src/index.ts`: id, actions, events, types.
2. **Hub part** (if the module needs the PC): a `HubModule`.
3. **Edge part**: a view shown on the XENEON EDGE.

A module is either **built in** (compiled into Raidtech Edge Hub and the interface) or **installed** (a folder in
`%APPDATA%\RaidtechEdge\modules\<id>\`, loaded while the hub runs). Both use the same contracts.

## Hub part

```ts
import type { HubModule } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { tr } from "../../i18n.ts";

export function createHelloModule(): HubModule {
  let ctx;
  return {
    info: { id: "hello", name: "Hello", version: "0.1.0" },
    start(context) { ctx = context; },                    // ctx.log, ctx.dir, ctx.broadcast(), ctx.clientCount()
    onClientsChanged(count) { /* start/stop polling */ },
    handle(action, payload) {
      if (action === "ping") return { pong: Date.now() };  // value sent back to the widget
      throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`)); // error sent back to the widget
    },
  };
}
```

`ctx.dir` is `%APPDATA%\RaidtechEdge\modules-data\<id>\`: keep the module's settings and caches there. It is never
deleted when the module is updated or removed, so a reinstalled module finds its settings again.

Built in: add it to the `builtins` list in `apps/hub/src/app.ts`.

## Edge part

```tsx
import { hub } from "../../hub.ts";
import { useHubEvent } from "../../hooks.ts";
import { tr } from "../../i18n.ts";

export function HelloView() {
  const tick = useHubEvent<number>("hello", "tick");
  return <button onClick={() => hub.request("hello", "ping")}>{tr("Ping", "Ping")} ({tick})</button>;
}
```

Built in: add it to `builtins` in `apps/widget/src/modules/registry.ts`:

```ts
{ id: "hello", get name() { return tr("Hello", "Bonjour"); }, icon: SomeIcon, hubModule: "hello", View: HelloView }
```

With `hubModule`, the shell automatically shows a "start Raidtech Edge Hub" screen while the module is unavailable.

Every module opens from the home screen. The dock works like the Windows taskbar: Home, Edges and Apps are fixed at
the top, then up to 3 apps of the user's (`DockLayout.slots`, hub 0.12+). A long press on the dock switches to edit
mode: drag an app to move it, its cross removes it, **+** adds one. The layout is saved by the hub and shared by every
screen.

## Installed modules

An installed module is a folder:

```
%APPDATA%\RaidtechEdge\modules\hello\
  manifest.json
  hub.js        PC side: CommonJS (or .mjs), default export = HubModule or a function returning one
  view.js       Edge side: a classic script that calls window.RaidtechEdge.register()
  view.css      optional
  icon.svg      optional
```

```json
{
  "id": "hello",
  "name": { "en": "Hello", "fr": "Bonjour" },
  "version": "1.0.0",
  "description": { "en": "Says hello", "fr": "Dit bonjour" },
  "author": "you",
  "sdk": 1,
  "minHub": "0.10.0",
  "hub": "hub.js",
  "view": "view.js",
  "style": "view.css",
  "icon": "icon.svg"
}
```

- `hub` or `view` may be left out (a module with only a view, or only a PC side).
- `addonOf` (hub 0.14+) makes the module an add-on of another Edge: no dock button, a tab inside that Edge.
  `addonOfMin` is the oldest version of that Edge it needs. The Store installs it only once that Edge is there (and new
  enough), and uninstalling that Edge removes its add-ons too (their data stays).
- `"kind": "cosmetic"` with `"target": "island"` (hub 0.16.21+) makes it a **style** (a skin) for the Edge Islands,
  listed in the Store's **Styles** tab under the Edge Island filter: only a `style` (plus its icon, pictures and fonts),
  no `hub`, `view` or `addonOf`, and `minHub` 0.16.21 or newer. Nothing runs on the PC and it is no Edge (no dock
  button, no tile); the interface loads its stylesheet and swaps it in place on an update. Every rule sits under
  `[data-skin~="<id>"]` (`~=`: several styles are worn at once), so it only shows while the user wears it; the
  catalogue's check refuses `@import`, a `url()` outside its own folder (`data:image/…` is fine), `[data-skin="<id>"]`
  and a rule outside that scope.
  - `slot` (hub 0.16.23+): `"shape"`, `"material"` (the default) or `"effect"`. The user wears one style per slot;
    wearing another one of the same slot replaces it. Each slot owns its own elements and properties and hands the
    rest over through variables, so any shape, material and effect combine (hub 0.16.24+: the island layers
    `.hisl::after` and `.hisl-fx`, `--isl-bar-radius`, `--isl-part-radius`, `--isl-edge`, `--isl-art-filter`). The
    catalogue's check refuses a rule that steps on another slot: [DESIGN.md](DESIGN.md#wearing-several).
  - `conflicts` (hub 0.16.23+): what it cannot be worn with, whatever their slot; wearing it takes them off (either
    side declaring it is enough), and its card says "Replaces …" first. An id, or (hub 0.16.24+)
    `"slot:<shape|material|effect>"` for every style of a slot: the way for a style that has to draw where another slot
    does, which the catalogue's check then allows.

  The hooks a style can use are in [DESIGN.md](DESIGN.md#what-a-skin-can-hook-onto); the four published styles, in
  [`cosmetics/`](../cosmetics), are worked examples.

  ```json
  { "id": "liquid-glass", "name": { "en": "Liquid glass", "fr": "Verre liquide" }, "version": "1.2.0", "author": "you",
    "sdk": 1, "minHub": "0.16.24", "kind": "cosmetic", "target": "island", "slot": "material", "style": "skin.css",
    "icon": "icon.svg" }
  ```
- `changelog` (hub 0.15+) lists what changed in each version, newest first; the Store shows it with updates (Updates
  tab, the module's card, the **What's new** window after an update). It keeps the 10 newest versions; a malformed
  entry is skipped, never an error. Older hubs ignore it.

  ```json
  "changelog": [
    { "version": "1.1.0", "notes": [{ "en": "Bigger buttons.", "fr": "Boutons plus grands." }] },
    { "version": "1.0.1", "notes": ["A fix, in English only."] }
  ]
  ```
- The hub watches the folder: a module dropped, changed or deleted is loaded, reloaded or removed without restarting,
  and the Edge follows (a changed view reloads the page). The Edges app shows it; a module that cannot run says why
  there. Control panel → **Settings → Edges folder** reads the folder again or opens it on the PC.
- An installed module with the id of a built-in one (`launcher`, `media`, `system`) replaces it; the
  built-in one comes back when it is removed. `ui`, `store`, `update` and `hub` are reserved.
- Only the files named in the manifest are served to the Edge, at `/m/store/pkg/<id>/<file>`.
- Modules run with the hub's privileges: only install code you trust.

### The Store

The **Store** module (on the home screen, and from **Add Edges** in the Edges app) lists the modules of the catalogue
[`raidtech-edge-modules`](https://github.com/raidoudou/raidtech-edge-modules): **Discover** (the Edges), **Add-Ons**
(hub 0.15+), **Installed** and **Updates** (with each update's patch notes, from the manifest's `changelog`). The hub reads its `catalog.json` at start, then every 6 hours (and when the Store is opened after 10
minutes).

- Each catalogue entry pins its files to one commit of that repository, with the size and SHA-256 of every file. The hub
  downloads them from `raw.githubusercontent.com` only, checks each one, writes them to a staging folder, then swaps the
  folder in. A file that does not match aborts the install and leaves the installed version alone.
- A module installed from the Store carries a `.store.json` marker; one dropped in by hand stays "local" and is never
  updated or replaced by the Store.
- `revoked.json` in the catalogue repository disables a version on every PC at the next check.
- Uninstalling keeps `modules-data\<id>`: reinstall and the settings come back. **Erase data** in the module's card
  removes them.
- Discord is in the Store since 0.10. A hub that had Discord set up installs it by itself once.

To publish a module, open a pull request on the catalogue repository: the CI checks it, and once merged
`catalog.json` is rebuilt pinned to the merge commit.

### What modules get

**On the Edge**, `window.RaidtechEdge`:

```js
const { preact, "preact/hooks": hooks, "preact/jsx-runtime": jsx, hub, hooks: edgeHooks, i18n, icons, nav, slider } = RaidtechEdge.libs;
RaidtechEdge.register({ id: "hello", View, useIsland, Island, useAlert, useGlance, icon, color: "#5865f2" }); // name and icon default to the manifest's
```

On screen an installed module is called an **Edge** ("un Edge", "des Edges" in French); the device itself is "the
Xeneon". Every Edge is in the **Edges** app of the dock (as a big app icon, the Store's other Edges after it) and on
the home screen; only the ones the user puts in the dock (its **+** in edit mode, or ⋯ in the Edges app's
rearrange mode) get their own dock button.

`color` (optional, hub 0.12.4+) is the Edge's brand color: its icon in the Edges app is a rounded square of that
color (default: the accent).

`useGlance` (optional, hub 0.11+) is a hook that returns one short line for the Edge's icon: `null`, a string, or
`{ text, live: true }` while something happens right now (a call, a recording): the line turns red.
Hub 0.12.4+: add `people` (`[{ name, avatar?, speaking? }]`, absolute avatar URLs) to show who is there instead of
the text, in a pill like the Edge Island: `image` (absolute URL, e.g. a server's icon), `label` (e.g. the voice
channel's name, 0.12.5+) and at most 4 faces, "+N" for the others; `speaking` draws a green ring (0.12.5+).
`useAlert` still drives the red dot: an Edge outside the dock lights up the Edges button instead.

#### The Edge Island (`useIsland`, hub 0.16+)

While another view is on screen, an Edge can show a pill at the top (or bottom) of the Xeneon: a call, a game
running, a pop-up. Since hub 0.16 the **interface** draws it: the Edge only describes it with a hook, and the hub
places it where it covers no button or text, animates it (drop in, morph, slide, shrink away), arbitrates between
Edges and applies the user's island settings (control panel → **Edge Islands**: move / hide / stay over the view,
top or bottom, 1 to 3 at once, animations, quiet while playing, one switch per Edge, recent pop-ups). The look
follows the styles the user wears (hub 0.16.20+, several at once since 0.16.23, CSS only, see [DESIGN.md](DESIGN.md#what-a-skin-can-hook-onto)):
an Edge describes what its island says, never how it is dressed.

```js
useIsland: () => (inCall ? {
  key: "call",                       // a new key morphs the pill and plays its entry again
  priority: "live",                  // "call" > "alert" > "live" > "info": the order between Edges
  leading: { faces: [{ id, name, avatar, speaking }] },   // or { image }, { icon }, { meters: [{ value, color }] }
  title: "Squad night", subtitle: "4 in voice", timer: since,
  tone: speaking ? "live" : undefined,                    // "ring" | "live" | "join" | "leave" | "danger"
  actions: [
    { id: "mute", icon: MicIcon, label: "Mute", pressed: muted, onTap: toggleMute },
    { id: "leave", icon: HangUpIcon, label: "Hang up", tone: "leave", onHold: leave, holdHint: "Hold to hang up" },
  ],
} : null)
```

- A tap on the pill opens the Edge (`onOpen` runs first, e.g. to remember which conversation to show).
- A pop-up sets `notify: true` (kept in the recent list) and `progress` (ms, a bar emptying); the Edge removes it
  itself. Islands cannot be swiped away (0.16.10+): `onDismiss` is no longer called.
- `game: true` marks a game running: with "quiet while playing", only calls, alerts and game islands show.
- `Custom` (a component) draws the inside of the pill when the building blocks are not enough; the pill, its place
  and its motion stay the interface's.
- A view can keep a zone clear of islands with the `data-island-avoid` attribute.
- An add-on gives `useIsland` too (`registerAddon`): its island is arbitrated with the others and opens its parent on
  its tab. It can keep `Island` too (hub 0.16.1+): its parent may draw it inside its own view, as RaiderFlare shows
  FlareSync's pop-ups in its top bar. An add-on with only `Island` is drawn by the hub over other views when its
  parent describes its island with `useIsland` (the parent no longer draws its add-ons' islands there).

Give `Island` as well for hubs older than 0.16 (a component that draws its own pill; `onOpen` opens the Edge): newer
hubs use `useIsland` when both are there, and still show an `Island` alone (placed and hidden with the others, not
arbitrated).

`hub` is the interface's own hub connection (`hub.request`, `hub.on`, `HUB_HTTP`), `i18n` its `tr()` and language.
Use these instead of bundling your own Preact or WebSocket.

**On the PC**, `globalThis.RaidtechEdgeHub`: `{ sdk, hubVersion, i18n: { tr, getLang, onLangChange }, module: { ModuleError }, runtime: { isExe }, screen, windows }`.

#### Stepping the window aside

`RaidtechEdgeHub.screen` (hub 0.16.31+, `ScreenAside` in `apps/hub/src/screen/aside.ts`) lets an Edge hand the
Xeneon to another program's own full-screen window, the way CockpitSwap does for Spooner Systems:

```js
const screen = globalThis.RaidtechEdgeHub.screen;   // undefined on older hubs
if (screen?.available()) screen.stepAside("cockpitswap"); // the hub's window hides, a strip stays on the dock's side
screen.onChange((state, reason) => {});               // { aside, owner? }, reason "module" | "swipe" | "screen"
screen.comeBack("cockpitswap");                       // only the module that asked can bring it back
```

`available()` is false while the interface runs inside iCUE (the hub cannot hide iCUE's widget). The user brings the
window back with a swipe from the strip; listen to `onChange` rather than assume it stays aside. Start the other
program first: until its window is up, the Xeneon shows nothing but the strip.

#### Sending a window to the Xeneon

`RaidtechEdgeHub.windows` (hub 0.16.34+, `ScreenWindows` in `apps/hub/src/screen/windows.ts`) puts any window of the PC
full screen on the Xeneon and back exactly where it was; the hub's window steps aside by itself. One window at a time,
whichever Edge asked:

```js
const windows = globalThis.RaidtechEdgeHub.windows;   // undefined on older hubs
if (windows?.available()) {                            // false inside iCUE, like screen.available()
  const open = await windows.list();                   // { id, title, app, pid, exe?, icon? (PNG, base64), minimized?, elevated? }
  const placed = await windows.send("my-edge", open[0].id); // + { filled, width, height }; the one already there goes back
}
windows.show("my-edge");                               // again after a swipe: the window stayed there; false when it is gone
await windows.giveBack("my-edge");                     // frame, place, size and state as before; the hub's window is back
windows.onChange((state, reason, error) => {});        // { owner?, window? }; "sent" | "dropped" | "back" | "closed" | …
windows.setDrop("my-edge", true);                      // takes the windows dragged onto the Xeneon with the mouse
```

- `send` rejects with a message to show as it is: the program runs as administrator (`elevated` says it in the list),
  does not respond, or refuses. `filled: false` means the program keeps a size of its own; it is there all the same.
- The window can leave by itself (closed, minimized, moved, screen unplugged): listen to `onChange`.
- Give it back in your `stop()`. The hub does it too when it stops, and after a crash.
- `exe` is for the PC side only: never send a program's path to the view, and only take ids from it.

### Building one from this repo

`modules/<id>/module.json` is the manifest plus a `build` section; `pnpm modules:build <id>` bundles it into
`modules/dist/<id>/`, and `--install` copies it to the modules folder:

```json
"build": { "hub": "hub.ts", "view": "view.ts", "files": { "icon.svg": "icon.svg" } }
```

The entries import the code like a built-in module does; imports of the interface's `hub.ts`, `hooks.ts`, `i18n.ts`,
`icons.tsx`, `shell/nav.ts`, `shell/Slider.tsx` and of Preact become `window.RaidtechEdge.libs`, and the hub's
`i18n.ts`, `module.ts` and `runtime.ts` become `globalThis.RaidtechEdgeHub` (`resourcePath()` then points next to
`hub.js`). Importing any other private file of the interface or the hub fails the build. `modules/discord` is the
example: the Discord module of the Store, built from this repo's code. Copy `modules/dist/<id>` into the catalogue
repository's `modules/<id>` to publish it.

To try a module without touching the installed hub, run a second hub from the repo on another port with its own data:

```powershell
$env:RAIDTECH_HUB_PORT = "47822"; $env:RAIDTECH_EDGE_HOME = "$env:TEMP\edge-dev"; pnpm hub -- --no-tray
```

then open `http://localhost:47822/m/ui/index.html` (the page talks to the hub that serves it).

## Good practices

- Touch targets ≥ 64 px, visual feedback on tap (`:active`).
- Sizes in container units (`cqh`, `cqw`, `cqmin`): the widget must work from 360 px to 2560 px, horizontal and vertical.
- Never let the hub run a command or a path coming from the widget: the widget sends **ids**, the hub decides.
- Every text shown to the user goes through `tr("English", "Français")`, on the widget and on the hub (errors and messages sent to the widget).
