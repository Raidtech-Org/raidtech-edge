import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { LANGS, UI_ID, type Lang, type UiLangPayload, type UiSettings } from "@raidtech/protocol";
import { getLang, onLangChange, setLang } from "../../i18n.ts";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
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
 * index.html is the same interface as a standalone page: the hub's own window on the XENEON EDGE (no iCUE).
 */
/** Files whose change triggers a widget reload. */
const WATCHED = ["app.js", "app.css"];

/** The hub settings shown in the control panel on the Edge (owned by app.ts). */
export interface UiSettingsSource {
  get(): UiSettings;
  set(patch: Partial<UiSettings>): Promise<void> | void;
  /** Called on every change, from the Edge or the tray. Returns the unsubscribe function. */
  onChange(fn: (settings: UiSettings) => void): () => void;
}

export function createUiModule(uiDir: string, pollMs = 500, settings?: UiSettingsSource): HubModule {
  let ctx: ModuleContext;
  let timer: NodeJS.Timeout | undefined;
  let offLang: (() => void) | undefined;
  let offSettings: (() => void) | undefined;
  let version = Date.now();
  const root = path.resolve(uiDir);
  const watched = WATCHED.map((f) => path.join(root, f));

  // Stat polling (fs.watchFile) instead of fs.watch: it survives the folder being
  // deleted/recreated by a rebuild, which silently kills fs.watch on Windows.
  const onChange = (curr: fs.Stats, prev: fs.Stats) => {
    if (curr.mtimeMs === prev.mtimeMs || curr.mtimeMs === 0) return; // unchanged or deleted
    clearTimeout(timer);
    timer = setTimeout(() => {
      version = Date.now();
      ctx.log.info("UI updated, reloading widgets");
      ctx.broadcast("changed", { version });
    }, 300);
  };

  return {
    info: { id: UI_ID, name: "Interface", version: "0.1.0" },

    start(context) {
      ctx = context;
      if (!fs.existsSync(root)) ctx.log.warn(`UI folder not found: ${root} (run "pnpm build")`);
      else ctx.log.info(`serving UI from ${root}`);
      for (const file of watched) fs.watchFile(file, { interval: pollMs, persistent: false }, onChange);
      // Language changed (here or from the tray): every widget switches at once.
      offLang = onLangChange((lang) => ctx.broadcast("lang", { lang } satisfies UiLangPayload));
      offSettings = settings?.onChange((s) => ctx.broadcast("settings", s));
    },

    stop() {
      for (const file of watched) fs.unwatchFile(file, onChange);
      clearTimeout(timer);
      offLang?.();
      offSettings?.();
    },

    async handle(action, payload) {
      if (action === "settings" || action === "set-settings") {
        if (!settings) throw new ModuleError("no settings on this hub");
        if (action === "set-settings") {
          const p = (payload ?? {}) as Partial<UiSettings>;
          const patch: Partial<UiSettings> = {};
          if (typeof p.blockMouse === "boolean") patch.blockMouse = p.blockMouse;
          if (typeof p.autostart === "boolean") patch.autostart = p.autostart;
          if (typeof p.lite === "boolean") patch.lite = p.lite;
          if (p.dock && typeof p.dock === "object") patch.dock = p.dock; // cleaned by the settings owner
          if (p.islands && typeof p.islands === "object") patch.islands = p.islands; // merged and cleaned by the owner
          await settings.set(patch);
        }
        return settings.get();
      }
      if (action === "version") return { version };
      if (action === "lang") return { lang: getLang() };
      if (action === "set-lang") {
        const lang = (payload as Partial<UiLangPayload> | undefined)?.lang;
        if (!LANGS.includes(lang as Lang)) throw new ModuleError("unknown language");
        setLang(lang as Lang);
        return null;
      }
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
