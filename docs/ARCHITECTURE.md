# Architecture

## The window on the XENEON EDGE (no iCUE)

Since 0.8.0 the hub shows the interface itself, without iCUE: the `screen` helper (`apps/hub/src/screen/`) is a
PowerShell/WinForms process, like the tray icon, that compiles `EdgeScreen.cs` at start and opens a borderless, topmost
WebView2 window over the whole XENEON EDGE. It loads `http://localhost:47821/m/ui/index.html` (`apps/widget/screen/index.html`,
copied into `dist/ui` by the build), the same bundle as the iCUE widget.

- **Which screen**: the monitor whose EDID id starts with `CRXED` (else the first 2560×720 screen). The window follows
  display changes and hides while no XENEON EDGE is connected.
- **Touch**: the Edge's touchscreen is a standard Windows HID touchscreen (`VID_27C0&PID_0859`), so no driver or iCUE is
  needed. Its other USB device (`VID_1B1C&PID_1D0D`, vendor usage page `FF1B`) only talks to iCUE.
- **Focus**: the window never activates (`WS_EX_NOACTIVATE`, `MA_NOACTIVATE`, `PA_NOACTIVATE`), so touching the Edge does
  not take the focus from a game. When a text field gets the focus, the page posts `keyboard:on` through
  `window.chrome.webview` (`apps/widget/src/screen.ts`); the window then activates to receive the keyboard, and on
  `keyboard:off` gives the focus back to the window that had it.
- **WebView2**: the runtime ships with Windows 10/11. The SDK files the helper needs
  (`Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll`, `WebView2Loader.dll`, from the
  `Microsoft.Web.WebView2` NuGet package, BSD license in `webview2/LICENSE.txt`) are in `apps/hub/src/screen/webview2/` and
  embedded in the exe. The WebView2 profile lives in `%APPDATA%\RaidtechEdge\webview2`.
- The tray item **Show on the XENEON EDGE** turns it on or off (`"edgeScreen"` in `settings.json`). Until it is used, the
  window is on without iCUE and off when iCUE is installed (`Program Files\Corsair\<…iCUE…>\iCUE.exe`), so iCUE widget
  users are not covered by it after updating. The hub restarts the helper when it crashes (up to 5 times per minute).
- **Stepping aside** (hub 0.16.31+): an Edge can make room for another program's own window on the Xeneon
  (`RaidtechEdgeHub.screen.stepAside(id)`, [MODULES.md](MODULES.md#stepping-the-window-aside); CockpitSwap does it for
  Spooner Systems). The hub sends `{"aside":true}` to the helper, which hides the window (and the mouse fence with it)
  and shows `AsideStrip`: a 24 px topmost strip, see-through but for its grip, on the dock's side, left when the screen is wide, at the
  bottom upright. A swipe from it toward the middle (48 px, touch, pen or mouse; a tap does nothing) shows the window
  again and prints `swipe-back`, which the hub passes on to the module (`apps/hub/src/screen/aside.ts`). The module
  can also bring it back (`comeBack`); a restarted helper is stepped aside again, and turning the window off brings it
  back. Not possible with the iCUE widget: `screen.available()` is false then.
- **Another program's window, full screen** (hub 0.16.34+): `RaidtechEdgeHub.windows`
  ([MODULES.md](MODULES.md#sending-a-window-to-the-xeneon)) sends any open window to the Xeneon and back; AppSwap
  lists them, CockpitSwap uses it for Spooner Systems' floating window. `apps/hub/src/screen/windows.ts` keeps who asked
  and ties it to the stepping aside; the work is done in the helper by `WindowPlacer.cs`, on a thread of its own so a
  program that hangs never freezes the hub's window:
  - Its place, size, maximized or minimized state, topmost and frame are noted first, in memory and in
    `<dataDir>/placed-window.txt`. Then the frame comes off, and the window covers the screen (a few pixels past it when
    the program draws an invisible margin, never onto a neighbor screen). A program that limits its size stays at that
    size: `filled` is false, nothing is forced. A title bar the program draws itself (browsers, Store apps) stays.
  - It never takes the focus and is not made topmost. While the hub's window covers it (after a swipe), it waits at the
    bottom of the pile; its taskbar button or Alt+Tab shows it again.
  - It leaves by itself when it is closed, minimized, hidden or moved away, or when the Xeneon is unplugged: its frame
    comes back and the hub's window too.
  - The hub stopping gives it back. If the hub or the helper is killed, a guard does it at once: a second `screen.ps1`
    (`-Recover -After <pid>`) that the helper starts with the first window it places. Should the
    guard be killed too, the next helper reads `placed-window.txt` and does it; so does the uninstaller.
  - Windows does not let a normal program move the window of one that runs as administrator: it is listed, marked, and
    refused with that reason.
- **Drag and drop** (hub 0.16.34+, when an Edge asks for it): the helper follows windows being moved with the mouse
  (`EVENT_SYSTEM_MOVESIZESTART` / `END`, no polling while none is) and shows `DropZone` over the Xeneon once the cursor
  comes near; the window dropped there fills it, Escape cancels. "Keep the mouse off the Xeneon" lets the mouse through
  for as long as a window is dragged. A program that locks the mouse to the main screen (Spooner Systems does, while it
  runs) still stops it at the border: nothing can be dropped there then, the list still works.

## Why two programs?

An iCUE widget is an HTML/JS page running in a Chromium embedded in iCUE (QtWebEngine). It can display things, react to touch (`"interactive": true`) and make `fetch`/WebSocket calls to hosts declared in `manifest.json`. It **cannot** launch a program, read the system or connect to Discord locally, and iCUE does not let a widget open another one.

Hence:

- **A single widget** that holds every view (internal navigation).
- **A PC companion** (the hub) that exposes modules on `ws://localhost:47821`. Marketplace Discord widgets use the same model (a local "bridge").

## Loader + interface served by the hub

The `.icuewidget` only contains `static/`: an `index.html` that declares the iCUE settings and loads
`http://localhost:47821/m/ui/app.js` and `app.css`. The bundle is built in `apps/widget/dist/ui` and served
by the hub's `ui` module (folder can be changed with `RAIDTECH_UI_DIR`). When that folder changes, the hub sends
the `ui/changed` event and every widget runs `location.reload()`.

Result: interface updates without re-importing, and live reload on the Edge during development.
If the hub is missing, the loader shows "Raidtech Edge Hub not connected" and retries every 3 s.

The `update` module updates the hub itself from the repository's GitHub releases (`RaidtechEdgeHub.exe` asset,
URL restricted to `github.com/raidoudou/raidtech-edge/releases/download/`, size and SHA-256 checked). It starts the
downloaded exe through `Start-Process` (outside the hub's process tree, so it survives the installer's `taskkill /T`),
which stops the old hub, copies itself and starts the new version. When a widget gets a `hello` with a `hubVersion`
different from the one it knew, it runs `location.reload()` to load the new hub's interface.

## Language

English by default, French as an option. The hub owns the choice (tray menu → Language, or `ui/set-lang` from the hub
panel on the Edge), saves it in `<dataDir>/settings.json`, sends it in `hello.lang` and broadcasts `ui/lang` when it
changes. Texts are written in place with `tr("English", "Français")` on both sides (`apps/widget/src/i18n.ts`,
`apps/hub/src/i18n.ts`); messages the hub sends to the widget (Discord errors, system messages, update status) are
translated by the hub. The widget keeps the last language in `localStorage` so the UI and the offline loader start in it.

## Layout

```
apps/
  widget/            iCUE widget (Preact + esbuild)
    static/          the iCUE loader: index.html, manifest.json, translation.json, icon
    src/shell/       dock, navigation, toasts, "hub missing" screen, control panel (time, status, updates, settings)
    src/islands/     the Edge Islands: probes run each Edge's useIsland, the host draws, places and arbitrates them
    src/modules/     one view per module + registry.ts
    src/hub.ts       WebSocket client (auto reconnect, requests with timeout, events)
    src/i18n.ts      language (tr, locale)
    dev/preview.html preview at the Edge's sizes (dev only)
  hub/               PC companion (Node.js ≥ 24, TypeScript run natively)
    src/server.ts    HTTP + WebSocket, routing to modules, Origin check
    src/modules/     built-in modules (ui, update, launcher, system, discord)
    src/tray/        tray icon: tray.ps1 (WinForms) driven in JSON over stdin/stdout
    src/screen/      the window on the XENEON EDGE: screen.ps1 + EdgeScreen.cs (WebView2), WindowPlacer.cs (other
                     programs' windows there and back), webview2/ SDK files
    src/autostart.ts "Start with Windows" (HKCU\…\Run key)
    src/i18n.ts      language (tr, settings.json)
packages/
  protocol/          shared types and constants
```

## Protocol

JSON frames over one WebSocket:

| Direction | Message | Role |
|---|---|---|
| hub → widget | `{ t: "hello", protocol, hubVersion, modules[], lang }` | on connect |
| widget → hub | `{ t: "req", id, module, action, payload? }` | request |
| hub → widget | `{ t: "res", id, ok: true, data }` / `{ ..., ok: false, error }` | response |
| hub → widget | `{ t: "evt", module, event, payload }` | pushed event |

HTTP resources: `GET /health`, and `GET /m/<module>/...` routed to `HubModule.http()` (e.g. launcher icons).

## iCUE constraints

- `index.html`: the `<head>` is parsed as **strict XML** (self-closed empty tags `<meta ... />`). `<title>` is required.
- Scripts are loaded as classic scripts: **IIFE** bundle, Chromium 130 target.
- No inline `<style>` in the `<head>` (the CLI flags it): loader CSS lives in `static/styles/loader.css`.
- Every network host must be declared in `manifest.permissions`; for localhost the port is required → **fixed** port 47821.
- `icuewidget validate` checks all of that; `pnpm --filter @raidtech/widget validate`.

## Seen on the device

- iCUE connects to the hub with the `Origin: null` header. A web page can send it too (`<iframe sandbox="allow-scripts">`),
  and not every browser asks before a site reaches localhost, so `isAllowedOrigin` accepts `null` (and `file:`, `qrc:`)
  only when the User-Agent names iCUE's engine, `QtWebEngine/`: a page cannot change that header on a WebSocket. The
  hub's own window is not concerned (its origin is `http://localhost:47821`).
- A site can also point its own name at 127.0.0.1 (DNS rebinding) and read the hub's HTTP pages as its own: the hub
  answers 403 to any request, HTTP or WebSocket, whose `Host` is not `localhost`, `127.0.0.1` or `[::1]`
  (`isLoopbackHost`). A path with a broken escape (`%zz`) gets 400 before any module sees it.
- iCUE may open **two** instances of the widget at once (preview in the iCUE app + the Edge screen): the hub must support several clients.
- On import, iCUE shows the `localhost:47821` permission to the user, who can turn it off.

## Still unknown

- Whether iCUE keeps QtWebEngine's default User-Agent (Qt 6.9 puts `QtWebEngine/<version>` in it, a program can change
  it): not tested, left to users' feedback. If its widget stays on
  "not connected", `hub.log` gives what it sent (`rejected WebSocket from origin null, host localhost:47821 (<User-Agent>)`).
- Exact pixel size of each of the Edge's 8 layouts (the dev preview uses approximations; the CSS is fully adaptive through container queries).
