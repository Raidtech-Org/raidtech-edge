# Writing a module

A module has up to three parts:

1. **Contract** (optional but recommended) in `packages/protocol/src/index.ts`: id, actions, events, types.
2. **Hub part** (if the module needs the PC) in `apps/hub/src/modules/<id>/index.ts`.
3. **Widget view** in `apps/widget/src/modules/<id>/`, registered in `registry.ts`.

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

Then add it to the module list in `apps/hub/src/app.ts`.

### External module (without rebuilding the hub)

Drop an ES module in `%APPDATA%\RaidtechEdge\modules\<name>\index.js` whose default export is a `HubModule` (or a function returning one). It is loaded when the hub starts.

## Widget view

```tsx
import { hub } from "../../hub.ts";
import { useHubEvent } from "../../hooks.ts";
import { tr } from "../../i18n.ts";

export function HelloView() {
  const tick = useHubEvent<number>("hello", "tick");
  return <button onClick={() => hub.request("hello", "ping")}>{tr("Ping", "Ping")} ({tick})</button>;
}
```

In `registry.ts`:

```ts
{ id: "hello", get name() { return tr("Hello", "Bonjour"); }, icon: SomeIcon, hubModule: "hello", View: HelloView }
```

With `hubModule`, the shell automatically shows a "start Raidtech Edge Hub" screen while the module is unavailable.

## Good practices

- Touch targets ≥ 64 px, visual feedback on tap (`:active`).
- Sizes in container units (`cqh`, `cqw`, `cqmin`): the widget must work from 360 px to 2560 px, horizontal and vertical.
- Never let the hub run a command or a path coming from the widget: the widget sends **ids**, the hub decides.
- Every text shown to the user goes through `tr("English", "Français")`, on the widget and on the hub (errors and messages sent to the widget).
