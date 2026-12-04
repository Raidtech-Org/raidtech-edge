import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  MODULE_SDK,
  STORE_ID,
  type LocalText,
  type ModuleManifest,
  type PackageInfo,
  type StoreState,
} from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import type { Logger } from "../../log.ts";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { isExe } from "../../runtime.ts";
import type { Hub } from "../../server.ts";
import { isNewer } from "../update/index.ts";

/**
 * Installed modules: one folder each in <dataDir>\modules\<id>\ with a manifest.json and the files it names
 * (hub.js for the PC side, view.js / view.css / icon for the Edge). The store loads them at start, serves their
 * Edge files at /m/store/pkg/<id>/<file>, and adds, reloads or removes them while the hub runs when the folder
 * changes. Their data lives in <dataDir>\modules-data\<id>\ (ModuleContext.dir), which the store never touches.
 *
 * A folder with only an index.js (the format before manifests) still loads, without an Edge side.
 * Modules run with the hub's privileges: only install code you trust.
 */

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Module ids an installed module can never take: the hub's own. */
const RESERVED = new Set(["hub", "ui", "store", "update"]);
/** A relative file name inside the module folder: "view.js", "assets/icon.svg". */
const FILE_RE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;

const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
};

export interface StoreOptions {
  /** <dataDir>\modules */
  dir: string;
  hubVersion: string;
  log: Logger;
  /** Built-in modules an installed one may replace (same id), by factory: they come back when it is removed. */
  builtins?: Record<string, () => HubModule>;
  /** Reload when the folder changes (default true). */
  watch?: boolean;
}

interface Loaded {
  info: PackageInfo;
  dir: string;
  manifest?: ModuleManifest;
  stamp: string;
  /** Running on the hub (absent when it failed). */
  module?: HubModule;
}

const textOf = (t: LocalText | undefined) => (typeof t === "string" ? t : (t?.en ?? ""));

function isLocalText(v: unknown): v is LocalText {
  if (typeof v === "string") return v.trim().length > 0;
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.en === "string" && o.en.trim().length > 0 && (o.fr === undefined || typeof o.fr === "string");
}

/** Checks a manifest.json; throws a readable error (in the current language). */
export function parseManifest(raw: unknown, hubVersion: string): ModuleManifest {
  if (!raw || typeof raw !== "object") throw new Error(tr("manifest.json is not an object", "manifest.json n'est pas un objet"));
  const m = raw as Record<string, unknown>;
  const bad = (field: string) => new Error(tr(`manifest.json: invalid "${field}"`, `manifest.json : « ${field} » invalide`));
  if (typeof m.id !== "string" || !ID_RE.test(m.id)) throw bad("id");
  if (RESERVED.has(m.id)) throw new Error(tr(`the id "${m.id}" is reserved`, `l'id « ${m.id} » est réservé`));
  if (!isLocalText(m.name)) throw bad("name");
  if (typeof m.version !== "string" || !/^\d+(\.\d+)*/.test(m.version)) throw bad("version");
  if (m.description !== undefined && !isLocalText(m.description)) throw bad("description");
  if (m.author !== undefined && typeof m.author !== "string") throw bad("author");
  if (typeof m.sdk !== "number" || !Number.isInteger(m.sdk) || m.sdk < 1) throw bad("sdk");
  if (m.sdk > MODULE_SDK)
    throw new Error(tr("made for a newer Raidtech Edge Hub: update the hub", "prévu pour un Raidtech Edge Hub plus récent : mets le hub à jour"));
  if (m.minHub !== undefined && (typeof m.minHub !== "string" || !/^\d/.test(m.minHub))) throw bad("minHub");
  if (typeof m.minHub === "string" && isNewer(m.minHub, hubVersion))
    throw new Error(tr(`needs Raidtech Edge Hub ${m.minHub} or newer`, `demande Raidtech Edge Hub ${m.minHub} ou plus récent`));
  for (const f of ["hub", "view", "style", "icon"] as const) {
    const v = m[f];
    if (v !== undefined && (typeof v !== "string" || !FILE_RE.test(v) || v.split("/").includes(".."))) throw bad(f);
  }
  if (m.style !== undefined && !String(m.style).endsWith(".css")) throw bad("style");
  if (m.view !== undefined && !String(m.view).endsWith(".js")) throw bad("view");
  if (m.icon !== undefined && !/\.(svg|png|webp)$/i.test(String(m.icon))) throw bad("icon");
  if (m.hub === undefined && m.view === undefined) throw new Error(tr("manifest.json names neither hub nor view", "manifest.json n'indique ni hub ni view"));
  return {
    id: m.id,
    name: m.name,
    version: m.version,
    description: m.description as LocalText | undefined,
    author: m.author as string | undefined,
    sdk: m.sdk,
    minHub: m.minHub as string | undefined,
    hub: m.hub as string | undefined,
    view: m.view as string | undefined,
    style: m.style as string | undefined,
    icon: m.icon as string | undefined,
  };
}

/**
 * Loads a module file, fresh each time it changed. A CommonJS file (what modules/build.mjs makes) is required
 * after dropping it from the require cache: import() would hand back the cached copy whatever the query.
 * An .mjs file is imported with a query that changes with the files (the executable cannot import(): it requires).
 */
async function loadFile(entry: string, stamp: string): Promise<{ default?: unknown }> {
  if (isExe() || !entry.endsWith(".mjs")) {
    const req = createRequire(entry);
    delete req.cache[req.resolve(entry)];
    const mod = req(entry);
    return mod && typeof mod === "object" && "default" in mod ? mod : { default: mod };
  }
  return import(`${pathToFileURL(entry).href}?v=${encodeURIComponent(stamp)}`);
}

/** Changes when any file of the module changes (date or size): it is reloaded. */
async function stampOf(dir: string): Promise<string> {
  const parts: string[] = [];
  const walk = async (d: string, depth: number) => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 3) await walk(p, depth + 1);
      } else {
        const s = await fsp.stat(p);
        parts.push(`${path.relative(dir, p)}:${s.size}:${Math.round(s.mtimeMs)}`);
      }
    }
  };
  await walk(dir, 0);
  return parts.sort().join("|");
}

export interface StoreModule extends HubModule {
  /** Reads the folder and loads every module, before the hub starts. Returns them and the built-ins they replace. */
  loadAll(): Promise<{ modules: HubModule[]; replaces: Set<string> }>;
  /** Called once the hub runs: later changes are applied to it. */
  attach(hub: Hub): void;
  rescan(): Promise<StoreState>;
  state(): StoreState;
}

export function createStoreModule(opts: StoreOptions): StoreModule {
  const { log } = opts;
  const builtins = opts.builtins ?? {};
  const loaded = new Map<string, Loaded>();
  let ctx: ModuleContext | undefined;
  let hub: Hub | undefined;
  let watcher: fs.FSWatcher | undefined;
  let timer: NodeJS.Timeout | undefined;
  let scanning: Promise<StoreState> | undefined;
  let again = false;

  const state = (): StoreState => ({
    packages: [...loaded.values()].map((l) => l.info).sort((a, b) => a.id.localeCompare(b.id)),
  });

  const url = (id: string, file?: string) => (file ? `/m/${STORE_ID}/pkg/${id}/${file}` : undefined);

  /** Reads one folder: its manifest (or a legacy index.js) and, if all is well, its hub module. */
  async function load(folder: string): Promise<Loaded | undefined> {
    const dir = path.join(opts.dir, folder);
    const stamp = await stampOf(dir).catch(() => "");
    const fallbackInfo = (id: string): PackageInfo => ({ id, name: id, version: "0.0.0", source: "local" });
    let manifest: ModuleManifest | undefined;
    const manifestFile = path.join(dir, "manifest.json");
    let hubEntry: string | undefined;

    if (fs.existsSync(manifestFile)) {
      try {
        manifest = parseManifest(JSON.parse(await fsp.readFile(manifestFile, "utf8")), opts.hubVersion);
      } catch (err) {
        const error = err instanceof SyntaxError ? tr("manifest.json is not valid JSON", "manifest.json n'est pas du JSON valide") : (err as Error).message;
        log.warn(`module folder "${folder}": ${error}`);
        return { info: { ...fallbackInfo(folder), error }, dir, stamp };
      }
      for (const f of [manifest.hub, manifest.view, manifest.style, manifest.icon]) {
        if (f && !fs.existsSync(path.join(dir, f))) {
          const error = tr(`file missing: ${f}`, `fichier manquant : ${f}`);
          log.warn(`module "${manifest.id}": ${error}`);
          return { info: { ...fallbackInfo(manifest.id), name: manifest.name, version: manifest.version, error }, dir, manifest, stamp };
        }
      }
      if (manifest.hub) hubEntry = path.join(dir, manifest.hub);
    } else {
      hubEntry = ["index.js", "index.mjs"].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
      if (!hubEntry) return undefined; // not a module folder
    }

    const info: PackageInfo = manifest
      ? {
          id: manifest.id,
          name: manifest.name,
          version: manifest.version,
          rev: createHash("sha1").update(stamp).digest("hex").slice(0, 12),
          description: manifest.description,
          author: manifest.author,
          source: "local",
          view: url(manifest.id, manifest.view),
          style: url(manifest.id, manifest.style),
          icon: url(manifest.id, manifest.icon),
        }
      : fallbackInfo(folder);

    let module: HubModule;
    if (hubEntry) {
      try {
        const mod = await loadFile(hubEntry, stamp);
        const value = typeof mod.default === "function" ? await mod.default() : mod.default;
        if (!value?.info?.id || typeof value.handle !== "function")
          throw new Error(tr("its hub file does not export a module", "son fichier hub n'exporte pas de module"));
        if (manifest && value.info.id !== manifest.id)
          throw new Error(tr(`its hub file is "${value.info.id}", not "${manifest.id}"`, `son fichier hub est « ${value.info.id} », pas « ${manifest.id} »`));
        module = value as HubModule;
        if (!manifest) Object.assign(info, { id: module.info.id, name: module.info.name, version: module.info.version });
      } catch (err) {
        const error = (err as Error).message ?? String(err);
        log.error(`cannot load module "${info.id}":`, err);
        return { info: { ...info, error }, dir, manifest, stamp };
      }
    } else {
      // Edge side only: a stub so widgets see it as available.
      const id = manifest!.id;
      module = {
        info: { id, name: textOf(manifest!.name), version: manifest!.version },
        handle(action) {
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
        },
      };
    }
    if (!ID_RE.test(info.id) || RESERVED.has(info.id)) {
      return { info: { ...info, error: tr(`the id "${info.id}" is reserved`, `l'id « ${info.id} » est réservé`) }, dir, manifest, stamp };
    }
    if (builtins[info.id]) info.overrides = true;
    return { info, dir, manifest, stamp, module };
  }

  async function readFolders(): Promise<string[]> {
    try {
      return (await fsp.readdir(opts.dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch {
      return [];
    }
  }

  /** Puts the built-in module with this id back, if an installed one had replaced it. */
  async function restoreBuiltin(id: string) {
    const make = builtins[id];
    if (make && hub && !hub.hasModule(id)) {
      log.info(`built-in module "${id}" is back`);
      await hub.addModule(make());
    }
  }

  async function doRescan(): Promise<StoreState> {
    const folders = await readFolders();
    const seen = new Set<string>();
    let changed = false;

    for (const folder of folders) {
      const dir = path.join(opts.dir, folder);
      const current = [...loaded.values()].find((l) => l.dir === dir);
      const stamp = await stampOf(dir).catch(() => "");
      if (current && current.stamp === stamp) {
        seen.add(current.info.id);
        continue;
      }
      const next = await load(folder);
      if (current) {
        // Changed on disk: stop the old one before the new one starts.
        loaded.delete(current.info.id);
        if (current.module) await hub?.removeModule(current.info.id);
        changed = true;
      }
      if (!next) continue;
      if (loaded.has(next.info.id) || seen.has(next.info.id)) {
        log.warn(`two module folders use the id "${next.info.id}", keeping the first one`);
        continue;
      }
      seen.add(next.info.id);
      if (next.module && hub) {
        if (next.info.overrides && hub.hasModule(next.info.id)) {
          log.info(`installed module "${next.info.id}" replaces the built-in one`);
          await hub.removeModule(next.info.id);
        }
        if (!(await hub.addModule(next.module))) {
          next.info.error = tr("failed to start (see hub.log)", "n'a pas pu démarrer (voir hub.log)");
          delete next.module;
          await restoreBuiltin(next.info.id);
        }
      }
      if (next.module) log.info(`installed module loaded: ${next.info.id} v${next.info.version}`);
      loaded.set(next.info.id, next);
      changed = true;
    }

    // Folders deleted: their modules go (their data stays in modules-data).
    for (const [id, l] of [...loaded]) {
      if (seen.has(id)) continue;
      loaded.delete(id);
      if (l.module) await hub?.removeModule(id);
      log.info(`installed module removed: ${id}`);
      await restoreBuiltin(id);
      changed = true;
    }

    const s = state();
    if (changed) ctx?.broadcast("changed", s);
    return s;
  }

  /** One scan at a time; a change during a scan triggers one more. */
  function rescan(): Promise<StoreState> {
    if (scanning) {
      again = true;
      return scanning;
    }
    scanning = doRescan().finally(() => {
      scanning = undefined;
      if (again) {
        again = false;
        void rescan();
      }
    });
    return scanning;
  }

  return {
    info: { id: STORE_ID, name: "Store", version: "0.1.0" },

    async loadAll() {
      fs.mkdirSync(opts.dir, { recursive: true });
      const modules: HubModule[] = [];
      const replaces = new Set<string>();
      for (const folder of await readFolders()) {
        const l = await load(folder);
        if (!l) continue;
        if (loaded.has(l.info.id)) {
          log.warn(`two module folders use the id "${l.info.id}", keeping the first one`);
          continue;
        }
        loaded.set(l.info.id, l);
        if (l.module) {
          modules.push(l.module);
          if (l.info.overrides) replaces.add(l.info.id);
          log.info(`installed module found: ${l.info.id} v${l.info.version}${l.info.overrides ? " (replaces the built-in one)" : ""}`);
        }
      }
      return { modules, replaces };
    },

    attach(h) {
      hub = h;
      // A module that did not start (hub dropped it) is marked as failed.
      for (const l of loaded.values()) {
        if (l.module && !h.hasModule(l.info.id)) {
          l.info.error = tr("failed to start (see hub.log)", "n'a pas pu démarrer (voir hub.log)");
          delete l.module;
        }
      }
    },

    rescan,
    state,

    start(context) {
      ctx = context;
      if (opts.watch === false) return;
      try {
        watcher = fs.watch(opts.dir, { recursive: true, persistent: false }, () => {
          clearTimeout(timer);
          timer = setTimeout(() => void rescan(), 800);
        });
        watcher.on("error", (err) => log.warn(`modules folder watch stopped: ${err.message}`));
      } catch (err) {
        log.warn(`cannot watch the modules folder: ${(err as Error).message}`);
      }
    },

    stop() {
      clearTimeout(timer);
      watcher?.close();
    },

    async handle(action) {
      if (action === "list") return state();
      if (action === "rescan") return rescan();
      if (action === "open-folder") {
        fs.mkdirSync(opts.dir, { recursive: true });
        spawn("explorer.exe", [opts.dir], { detached: true, stdio: "ignore" }).unref();
        return null;
      }
      throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
    },

    async http(subPath, _req, res) {
      const m = /^\/pkg\/([a-z0-9-]+)\/(.+)$/.exec(subPath);
      if (!m) return false;
      const l = loaded.get(m[1]!);
      const file = decodeURIComponent(m[2]!);
      const allowed = l?.manifest && !l.info.error && [l.manifest.view, l.manifest.style, l.manifest.icon].includes(file);
      const type = TYPES[path.extname(file).toLowerCase()];
      if (!allowed || !type) {
        res.writeHead(404);
        res.end();
        return true;
      }
      try {
        const data = await fsp.readFile(path.join(l.dir, file));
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
