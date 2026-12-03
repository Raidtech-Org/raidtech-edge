import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  LAUNCHER_ID,
  type LauncherAddPayload,
  type LauncherArrangePayload,
  type LauncherCatalogApp,
  type LauncherFavoritePayload,
  type LauncherItem,
  type LauncherLaunchPayload,
} from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import {
  APPS_FOLDER,
  appUserModelId,
  arrange,
  classifyTarget,
  defaultConfig,
  expandEnv,
  findStartApp,
  makeId,
  parseConfig,
  processHints,
  uriScheme,
  usefulStartApps,
  windowClasses,
  withFavorite,
  type LauncherEntry,
  type StartApp,
} from "./config.ts";
import { FrontHelper, type WindowMatch } from "./front.ts";
import { extractIcons, iconKey } from "./icons.ts";
import { listStartApps, uriHandlerFile } from "./windows.ts";

const ICON_ROUTE_RE = /^\/icons\/([a-f0-9]{40})\.png$/;
/** The Start menu list is read again when older than this (apps installed meanwhile). */
const START_APPS_TTL = 60_000;

export function createLauncherModule(): HubModule {
  let ctx: ModuleContext;
  let configPath = "";
  let cacheDir = "";
  let entries: LauncherEntry[] = [];
  let items: LauncherItem[] = [];
  let watcher: fs.FSWatcher | undefined;
  let reloadTimer: NodeJS.Timeout | undefined;
  /** Text of launcher.json as we last wrote it: our own writes do not trigger a reload. */
  let lastWritten = "";
  let startApps: StartApp[] = [];
  let startAppsAt = 0;
  let startAppsJob: Promise<StartApp[]> | undefined;
  const uriHandlers = new Map<string, Promise<string | undefined>>();
  const front = new FrontHelper();
  /** Icon extractions and reloads run one at a time. */
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };

  function refreshStartApps(force = false): Promise<StartApp[]> {
    if (!force && startAppsAt && Date.now() - startAppsAt < START_APPS_TTL) return Promise.resolve(startApps);
    startAppsJob ??= listStartApps()
      .then((apps) => {
        startApps = usefulStartApps(apps);
        startAppsAt = Date.now();
        return startApps;
      })
      .catch((err: Error) => {
        ctx.log.warn(`cannot list the Start menu apps: ${err.message}`);
        return startApps;
      })
      .finally(() => (startAppsJob = undefined));
    return startAppsJob;
  }

  /** Icon of an item: its own icon, its target, the program its URI opens, or the Start menu app of the same name. */
  async function iconSource(entry: LauncherEntry): Promise<string | undefined> {
    const exists = (p: string) => /^shell:/i.test(p) || fs.existsSync(p);
    if (entry.icon) {
      const icon = expandEnv(entry.icon);
      if (exists(icon)) return icon;
    }
    const target = expandEnv(entry.target);
    const scheme = uriScheme(target);
    if (!scheme) {
      if (exists(target)) return target;
    } else {
      if (!uriHandlers.has(scheme)) uriHandlers.set(scheme, uriHandlerFile(scheme));
      const handler = await uriHandlers.get(scheme);
      if (handler) return handler;
    }
    const app = findStartApp(startApps, entry.label);
    return app ? APPS_FOLDER + app.appId : undefined;
  }

  /** Hub URLs of these icon sources, extracting those missing from the cache. */
  function iconUrls(sources: (string | undefined)[]): Promise<(string | undefined)[]> {
    return serial(async () => {
      const keys = await Promise.all(sources.map((s) => (s ? iconKey(s) : undefined)));
      const jobs: { src: string; out: string }[] = [];
      const queued = new Set<string>();
      keys.forEach((key, i) => {
        if (!key || queued.has(key)) return;
        const out = path.join(cacheDir, `${key}.png`);
        if (!fs.existsSync(out)) {
          jobs.push({ src: sources[i]!, out });
          queued.add(key);
        }
      });
      if (jobs.length) {
        try {
          const failures = await extractIcons(cacheDir, jobs);
          failures.forEach((f) => ctx.log.warn(f));
        } catch (err) {
          ctx.log.warn(`icon extraction failed: ${(err as Error).message}`);
        }
      }
      // No URL for icons whose extraction failed.
      return keys.map((key) => (key && fs.existsSync(path.join(cacheDir, `${key}.png`)) ? `/m/${LAUNCHER_ID}/icons/${key}.png` : undefined));
    });
  }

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
    const next = parsed.items;
    const icons = await iconUrls(await Promise.all(next.map(iconSource)));
    entries = next;
    items = next.map((e, i) => {
      const item: LauncherItem = { id: e.id, label: e.label };
      if (e.color) item.color = e.color;
      if (icons[i]) item.icon = icons[i];
      if (e.favorite) item.favorite = true;
      return item;
    });
    ctx.log.info(`${items.length} item(s) loaded from ${configPath}`);
  }

  /** Writes launcher.json (Edge changes), reloads and tells every widget. */
  async function save(next: LauncherEntry[]): Promise<LauncherItem[]> {
    const text = JSON.stringify({ items: next }, null, 2) + "\n";
    lastWritten = text;
    await fsp.writeFile(configPath, text, "utf8");
    await load();
    ctx.broadcast("changed", items);
    return items;
  }

  function entryOf(payload: unknown): LauncherEntry {
    const id = (payload as Partial<LauncherLaunchPayload> | undefined)?.id;
    // Only ids from the user's own config: the widget never sends paths.
    const entry = entries.find((e) => e.id === id);
    if (!entry) throw new ModuleError(tr(`Unknown app "${String(id)}"`, `Application inconnue « ${String(id)} »`));
    return entry;
  }

  /** How to recognize the item's windows. Items opened by URI or path (calculator:, discord://) also like the Start menu app of the same name. */
  function windowMatch(entry: LauncherEntry): WindowMatch {
    const app = classifyTarget(entry.target) === "app" ? undefined : findStartApp(startApps, entry.label);
    const alias = app && { ...entry, target: APPS_FOLDER + app.appId };
    return {
      hints: [...new Set([...processHints(entry), ...(alias ? processHints(alias) : [])])],
      aumid: appUserModelId(entry) ?? (alias && appUserModelId(alias)) ?? "",
      classes: windowClasses(entry),
    };
  }

  async function launch(entry: LauncherEntry) {
    const target = expandEnv(entry.target);
    const kind = classifyTarget(target);
    const match = windowMatch(entry);
    // Already open: just bring its window to the front, never a second instance.
    const focus = await front.focus(match).catch(() => "closed" as const);
    if (focus !== "closed") {
      ctx.log.info(focus === "focused" ? `${entry.id} already open: brought to the front` : `${entry.id} already open, but Windows refused the focus`);
      return;
    }
    // Note the windows open now, so the app's new window is recognized afterwards.
    await front.snap().catch(() => {});
    const child =
      kind === "exe"
        ? spawn(target, entry.args ?? [], {
            cwd: entry.cwd ? expandEnv(entry.cwd) : path.dirname(target),
            detached: true,
            stdio: "ignore",
          })
        : kind === "app"
          ? // Installed app (Start menu): the shell starts it, Store apps included.
            spawn("explorer.exe", [target], { detached: true, stdio: "ignore" })
          : // ShellExecute: opens URIs, documents, folders and .lnk shortcuts with their default handler.
            spawn("rundll32.exe", ["url.dll,FileProtocolHandler", target], { detached: true, stdio: "ignore" });
    child.on("error", (err) => ctx.log.error(`launch "${entry.id}" failed: ${err.message}`));
    child.unref();
    ctx.log.info(`launched ${entry.id} (${kind}: ${target})`);
    // Started from the background (and the Edge's touch focuses iCUE): Windows would leave it behind.
    front
      .raise(match)
      .catch((err: Error) => ctx.log.info(`could not bring ${entry.id} to the front: ${err.message}`));
  }

  async function catalog(): Promise<LauncherCatalogApp[]> {
    const apps = await refreshStartApps();
    const icons = await iconUrls(apps.map((a) => APPS_FOLDER + a.appId));
    const added = new Map(entries.map((e) => [expandEnv(e.target).toLowerCase(), e.id]));
    return apps.map((a, i) => {
      const app: LauncherCatalogApp = { appId: a.appId, name: a.name };
      if (icons[i]) app.icon = icons[i];
      const itemId = added.get((APPS_FOLDER + a.appId).toLowerCase());
      if (itemId) app.itemId = itemId;
      return app;
    });
  }

  async function add(payload: Partial<LauncherAddPayload> | undefined): Promise<LauncherItem[]> {
    const appId = payload?.appId;
    if (typeof appId !== "string") throw new ModuleError(tr("No app given", "Aucune application indiquée"));
    // Only apps of the Start menu, as listed by the hub itself.
    let app = startApps.find((a) => a.appId === appId);
    if (!app) app = (await refreshStartApps(true)).find((a) => a.appId === appId);
    if (!app) throw new ModuleError(tr("This app is no longer installed", "Cette application n'est plus installée"));
    const target = APPS_FOLDER + app.appId;
    if (entries.some((e) => e.target.toLowerCase() === target.toLowerCase())) return items;
    const entry: LauncherEntry = { id: makeId(app.name, entries.map((e) => e.id)), label: app.name, target };
    if (payload?.favorite) entry.favorite = true;
    return save([...entries, entry]);
  }

  return {
    info: { id: LAUNCHER_ID, name: "Launcher", version: "0.2.0" },

    async start(context) {
      ctx = context;
      configPath = path.join(ctx.dir, "launcher.json");
      cacheDir = path.join(ctx.dir, "icons");
      front.warm();
      if (!fs.existsSync(configPath)) {
        const text = JSON.stringify(defaultConfig(await refreshStartApps()), null, 2) + "\n";
        await fsp.writeFile(configPath, text, "utf8");
        ctx.log.info(`created default config at ${configPath}`);
      }
      await load();
      // Icons found through the Start menu (items named like an installed app): reload once it is read.
      void refreshStartApps().then(async () => {
        if (entries.length === 0 || items.every((i) => i.icon)) return;
        await load();
        ctx.broadcast("changed", items);
      });
      // Hot-reload when the user edits launcher.json.
      watcher = fs.watch(path.dirname(configPath), (_event, file) => {
        if (file !== "launcher.json") return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(async () => {
          const text = await fsp.readFile(configPath, "utf8").catch(() => "");
          if (text === lastWritten) return;
          await load();
          ctx.broadcast("changed", items);
        }, 300);
      });
    },

    stop() {
      watcher?.close();
      clearTimeout(reloadTimer);
      front.close();
    },

    async handle(action, payload) {
      switch (action) {
        case "list":
          return items;
        case "launch":
          await launch(entryOf(payload));
          return null;
        case "catalog":
          return catalog();
        case "add":
          return add(payload as Partial<LauncherAddPayload> | undefined);
        case "remove": {
          const entry = entryOf(payload);
          return save(entries.filter((e) => e !== entry));
        }
        case "favorite": {
          const entry = entryOf(payload);
          const value = (payload as Partial<LauncherFavoritePayload>).value;
          const fav = typeof value === "boolean" ? value : !entry.favorite;
          // A new favorite goes last among the favorites (they are shown first).
          const rest = entries.filter((e) => e !== entry);
          const updated = withFavorite(entry, fav);
          const lastFav = rest.reduce((at, e, i) => (e.favorite ? i : at), -1);
          const at = fav ? lastFav + 1 : entries.indexOf(entry);
          rest.splice(at, 0, updated);
          return save(rest);
        }
        case "arrange": {
          const list = (payload as Partial<LauncherArrangePayload> | undefined)?.items;
          if (!Array.isArray(list) || !list.every((o) => o && typeof o.id === "string" && typeof o.favorite === "boolean")) {
            throw new ModuleError(tr("Invalid order", "Ordre invalide"));
          }
          return save(arrange(entries, list));
        }
        default:
          throw new ModuleError(tr(`Unknown action "${action}"`, `Action inconnue « ${action} »`));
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
