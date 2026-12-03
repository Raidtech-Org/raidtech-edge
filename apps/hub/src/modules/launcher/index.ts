import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { LAUNCHER_ID, type LauncherItem, type LauncherLaunchPayload } from "@raidtech/protocol";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { classifyTarget, defaultConfig, expandEnv, parseConfig, type LauncherEntry } from "./config.ts";
import { extractIcons, iconKey } from "./icons.ts";

const ICON_ROUTE_RE = /^\/icons\/([a-f0-9]{40})\.png$/;

export function createLauncherModule(): HubModule {
  let ctx: ModuleContext;
  let configPath = "";
  let cacheDir = "";
  let entries: LauncherEntry[] = [];
  let items: LauncherItem[] = [];
  let watcher: fs.FSWatcher | undefined;
  let reloadTimer: NodeJS.Timeout | undefined;

  async function load() {
    let raw: unknown;
    try {
      raw = JSON.parse(await fsp.readFile(configPath, "utf8"));
    } catch (err) {
      ctx.log.error(`cannot read ${configPath}: ${(err as Error).message}`);
      return;
    }
    const parsed = parseConfig(raw);
    parsed.warnings.forEach((w) => ctx.log.warn(`launcher.json ${w}`));
    entries = parsed.items;

    // Resolve icons, extracting only those missing from the cache.
    const jobs: { src: string; out: string }[] = [];
    const next: LauncherItem[] = [];
    for (const entry of entries) {
      const target = expandEnv(entry.target);
      const src = expandEnv(entry.icon ?? (classifyTarget(target) === "uri" ? "" : target));
      const key = src ? await iconKey(src) : undefined;
      let icon: string | undefined;
      if (key) {
        const out = path.join(cacheDir, `${key}.png`);
        if (!fs.existsSync(out)) jobs.push({ src, out });
        icon = `/m/${LAUNCHER_ID}/icons/${key}.png`;
      }
      next.push({ id: entry.id, label: entry.label, color: entry.color, icon });
    }
    if (jobs.length) {
      try {
        const failures = await extractIcons(cacheDir, jobs);
        failures.forEach((f) => ctx.log.warn(f));
      } catch (err) {
        ctx.log.warn(`icon extraction failed: ${(err as Error).message}`);
      }
    }
    // Drop icon URLs whose extraction failed.
    items = next.map((item) => {
      const m = item.icon && /([a-f0-9]{40})\.png$/.exec(item.icon);
      return m && !fs.existsSync(path.join(cacheDir, `${m[1]}.png`)) ? { ...item, icon: undefined } : item;
    });
    ctx.log.info(`${items.length} item(s) loaded from ${configPath}`);
  }

  function launch(entry: LauncherEntry) {
    const target = expandEnv(entry.target);
    const kind = classifyTarget(target);
    const child =
      kind === "exe"
        ? spawn(target, entry.args ?? [], {
            cwd: entry.cwd ? expandEnv(entry.cwd) : path.dirname(target),
            detached: true,
            stdio: "ignore",
          })
        : // ShellExecute: opens URIs, documents, folders and .lnk shortcuts with their default handler.
          spawn("rundll32.exe", ["url.dll,FileProtocolHandler", target], { detached: true, stdio: "ignore" });
    child.on("error", (err) => ctx.log.error(`launch "${entry.id}" failed: ${err.message}`));
    child.unref();
    ctx.log.info(`launched ${entry.id} (${kind}: ${target})`);
  }

  return {
    info: { id: LAUNCHER_ID, name: "Launcher", version: "0.1.0" },

    async start(context) {
      ctx = context;
      configPath = path.join(ctx.dir, "launcher.json");
      cacheDir = path.join(ctx.dir, "icons");
      if (!fs.existsSync(configPath)) {
        await fsp.writeFile(configPath, JSON.stringify(defaultConfig(), null, 2) + "\n", "utf8");
        ctx.log.info(`created default config at ${configPath}`);
      }
      await load();
      // Hot-reload when the user edits launcher.json.
      watcher = fs.watch(path.dirname(configPath), (_event, file) => {
        if (file !== "launcher.json") return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(async () => {
          await load();
          ctx.broadcast("changed", items);
        }, 300);
      });
    },

    stop() {
      watcher?.close();
      clearTimeout(reloadTimer);
    },

    handle(action, payload) {
      switch (action) {
        case "list":
          return items;
        case "launch": {
          const id = (payload as Partial<LauncherLaunchPayload> | undefined)?.id;
          // Only ids from the user's own config can be launched: the widget never sends paths.
          const entry = entries.find((e) => e.id === id);
          if (!entry) throw new ModuleError(`unknown launcher item "${String(id)}"`);
          launch(entry);
          return null;
        }
        default:
          throw new ModuleError(`unknown action "${action}"`);
      }
    },

    async http(subPath, _req, res) {
      const m = ICON_ROUTE_RE.exec(subPath);
      if (!m) return false;
      try {
        const data = await fsp.readFile(path.join(cacheDir, `${m[1]}.png`));
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end();
      }
      return true;
    },
  };
}
