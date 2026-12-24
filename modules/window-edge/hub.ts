// PC side of Window Edge: the open windows, the one sent to the Xeneon, and whether one dropped there fills it.
// The hub does the work on the windows (RaidtechEdgeHub.windows); this is the list, the choice and the option.
//
// Kept in ctx.dir\window-edge.json: the drag and drop option. The Edge only sends a window's id from the list.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import type { ScreenAside } from "../../apps/hub/src/screen/aside.ts";
import type { OpenWindow, ScreenWindows } from "../../apps/hub/src/screen/windows.ts";
import { WINDOW_EDGE_ID, type WindowItem, type WindowState } from "./types.ts";

export interface Deps {
  /** Both undefined on hubs older than 0.16.33. */
  windows(): ScreenWindows | undefined;
  screen(): ScreenAside | undefined;
}

export const realDeps: Deps = {
  windows: () => globalThis.RaidtechEdgeHub?.windows,
  screen: () => globalThis.RaidtechEdgeHub?.screen,
};

export function createWindowEdgeModule(deps: Deps = realDeps): HubModule {
  let ctx: ModuleContext | undefined;
  let drop = true;
  const unsubscribe: (() => void)[] = [];
  /** The icons listed so far, by a short hash: the Edge loads each one once. */
  const icons = new Map<string, Buffer>();

  const file = () => path.join(ctx!.dir, "window-edge.json");
  const load = () => {
    try {
      drop = JSON.parse(fs.readFileSync(file(), "utf8"))?.drop !== false;
    } catch {
      /* first start: on */
    }
  };
  const save = () => {
    fs.mkdirSync(ctx!.dir, { recursive: true });
    fs.writeFileSync(file(), JSON.stringify({ drop }));
  };

  const windows = () => {
    const w = deps.windows();
    if (!w?.available())
      throw new ModuleError(
        tr(
          "Only with the hub's own window on the Xeneon (tray menu: Show on the XENEON EDGE), not in iCUE.",
          "Seulement avec la fenêtre du hub sur le Xeneon (menu de l'icône : Afficher sur le XENEON EDGE), pas dans iCUE.",
        ),
      );
    return w;
  };

  const item = (w: OpenWindow): WindowItem => {
    let icon: string | undefined;
    if (w.icon) {
      const key = crypto.createHash("sha1").update(w.icon).digest("hex").slice(0, 16);
      if (!icons.has(key)) icons.set(key, Buffer.from(w.icon, "base64"));
      icon = `/m/${WINDOW_EDGE_ID}/icon/${key}.png`;
    }
    return {
      id: w.id,
      title: w.title,
      app: w.app,
      ...(icon ? { icon } : {}),
      ...(w.minimized ? { minimized: true } : {}),
      ...(w.elevated ? { elevated: true } : {}),
    };
  };

  const state = (): WindowState => {
    const w = deps.windows();
    const s = w?.state();
    const mine = s?.owner === WINDOW_EDGE_ID ? s.window : undefined;
    const aside = deps.screen()?.state();
    return {
      available: !!w?.available(),
      drop,
      ...(mine ? { window: { ...item(mine), filled: mine.filled, width: mine.width, height: mine.height } } : {}),
      showing: !!mine && !!aside?.aside && aside.owner === WINDOW_EDGE_ID,
    };
  };
  const push = () => ctx?.broadcast("state", state());

  return {
    info: { id: WINDOW_EDGE_ID, name: "Window Edge", version: "1.0.0" },
    start(context) {
      ctx = context;
      load();
      const w = deps.windows();
      const s = deps.screen();
      if (w) unsubscribe.push(w.onChange(push));
      if (s) unsubscribe.push(s.onChange(push));
      if (drop) w?.setDrop(WINDOW_EDGE_ID, true);
    },
    async stop() {
      for (const off of unsubscribe.splice(0)) off();
      const w = deps.windows();
      w?.setDrop(WINDOW_EDGE_ID, false);
      await w?.giveBack(WINDOW_EDGE_ID).catch(() => {}); // the hub itself is stopping: it gives it back too
    },
    async handle(action, payload) {
      const p = (payload && typeof payload === "object" ? payload : {}) as { id?: unknown; on?: unknown };
      switch (action) {
        case "state":
          return state();
        case "list": {
          const w = windows();
          const here = w.state().window?.id;
          return (await w.list()).filter((o) => o.id !== here).map(item);
        }
        case "send":
          await windows().send(WINDOW_EDGE_ID, String(p.id ?? ""));
          return state();
        case "show":
          if (!windows().show(WINDOW_EDGE_ID))
            throw new ModuleError(tr("This window is no longer on the Xeneon.", "Cette fenêtre n'est plus sur le Xeneon."));
          return state();
        case "back":
          await windows().giveBack(WINDOW_EDGE_ID);
          return state();
        case "set-drop":
          drop = p.on === true;
          save();
          deps.windows()?.setDrop(WINDOW_EDGE_ID, drop);
          push();
          return state();
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },
    http(subPath, _req, res) {
      const png = icons.get(/^\/icon\/([0-9a-f]{16})\.png$/.exec(subPath)?.[1] ?? "");
      if (!png) return false;
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" });
      res.end(png);
      return true;
    },
  };
}

export default createWindowEdgeModule;
