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

The user orders and hides modules from the control panel (time at the bottom of the dock → **Modules**); Home is
always shown. The layout is saved by the hub and shared by every screen.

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
- The hub watches the folder: a module dropped, changed or deleted is loaded, reloaded or removed without restarting,
  and the Edge follows (a changed view reloads the page). The control panel's **Modules** section shows it, with a
  reload button and a button that opens the folder on the PC. A module that cannot run says why there.
- An installed module with the id of a built-in one (`launcher`, `media`, `system`, `discord`) replaces it; the
  built-in one comes back when it is removed. `ui`, `store`, `update` and `hub` are reserved.
- Only the files named in the manifest are served to the Edge, at `/m/store/pkg/<id>/<file>`.
- Modules run with the hub's privileges: only install code you trust.

### What modules get

**On the Edge**, `window.RaidtechEdge`:

```js
const { preact, "preact/hooks": hooks, "preact/jsx-runtime": jsx, hub, hooks: edgeHooks, i18n, icons, nav, slider } = RaidtechEdge.libs;
RaidtechEdge.register({ id: "hello", View, Island, useAlert, icon }); // name and icon default to the manifest's
```

`hub` is the interface's own hub connection (`hub.request`, `hub.on`, `HUB_HTTP`), `i18n` its `tr()` and language.
Use these instead of bundling your own Preact or WebSocket.

**On the PC**, `globalThis.RaidtechEdgeHub`: `{ sdk, hubVersion, i18n: { tr, getLang, onLangChange }, module: { ModuleError }, runtime: { isExe } }`.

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
example: the Discord module built as an installable one.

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
