import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { UI_ID } from "@raidtech/protocol";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";

const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/**
 * Serves the widget UI bundle (app.js, app.css…) at /m/ui/<file>.
 * The iCUE widget is only a small loader that pulls this bundle from the hub,
 * so a new UI version reaches the XENEON EDGE without re-importing the widget:
 * when files change, every connected widget receives "changed" and reloads.
 */
export function createUiModule(uiDir: string): HubModule {
  let ctx: ModuleContext;
  let watcher: fs.FSWatcher | undefined;
  let timer: NodeJS.Timeout | undefined;
  let version = Date.now();
  const root = path.resolve(uiDir);

  const watch = () => {
    if (watcher || !fs.existsSync(root)) return;
    watcher = fs.watch(root, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        version = Date.now();
        ctx.log.info("UI updated, reloading widgets");
        ctx.broadcast("changed", { version });
      }, 400);
    });
    watcher.on("error", () => {
      // Directory deleted during a rebuild: re-arm the watcher shortly.
      watcher?.close();
      watcher = undefined;
      setTimeout(watch, 1000);
    });
  };

  return {
    info: { id: UI_ID, name: "Interface", version: "0.1.0" },

    start(context) {
      ctx = context;
      if (!fs.existsSync(root)) ctx.log.warn(`UI folder not found: ${root} (run "pnpm build")`);
      else ctx.log.info(`serving UI from ${root}`);
      watch();
      // The folder may appear later (first build): retry until it exists.
      if (!watcher) {
        const retry = setInterval(() => {
          watch();
          if (watcher) clearInterval(retry);
        }, 2000);
        retry.unref();
      }
    },

    stop() {
      watcher?.close();
      clearTimeout(timer);
    },

    handle(action) {
      if (action === "version") return { version };
      throw new ModuleError(`unknown action "${action}"`);
    },

    async http(subPath, _req, res) {
      const file = path.resolve(root, "." + decodeURIComponent(subPath));
      const type = TYPES[path.extname(file).toLowerCase()];
      if (!type || !file.startsWith(root + path.sep)) return false;
      try {
        const data = await fsp.readFile(file);
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end();
      }
      return true;
    },
  };
}
