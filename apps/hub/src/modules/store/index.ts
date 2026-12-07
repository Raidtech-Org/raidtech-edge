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
  STYLE_SLOTS,
  type CatalogItem,
  type ChangelogEntry,
  type LocalText,
  type ModuleManifest,
  type PackageInfo,
  type StoreIdPayload,
  type StoreJob,
  type StoreState,
} from "@raidtech/protocol";
import { CATALOG_URL, downloadFile, downloadModule, parseCatalog, totalSize, type Catalog, type CatalogEntry } from "./catalog.ts";
import { getLang, tr } from "../../i18n.ts";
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
  /** <dataDir>\modules-data, where modules keep their settings ("Erase data"). */
  dataDir?: string;
  /** The catalogue of raidtech-edge-modules. */
  catalog?: {
    url?: string;
    fetch?: typeof fetch;
    /** Read at start and every 6 h (default true). */
    autoCheck?: boolean;
  };
  /**
   * Modules to install by themselves once the catalogue is read, if they are not installed (e.g. Discord for those
   * who used it while it was built in). `done` is called once each is installed, so it happens only once.
   */
  autoInstall?: { ids: string[]; done(id: string): void };
}

/** Written in a module folder installed from the catalogue. */
const STORE_MARK = ".store.json";
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 10_000;
const RETRY_MS = 10 * 60 * 1000;

interface Loaded {
  info: PackageInfo;
  dir: string;
  manifest?: ModuleManifest;
  stamp: string;
  /** Running on the hub (absent when it failed). */
  module?: HubModule;
  /** Its version was withdrawn from the catalogue when it was read: not running. */
  revoked?: boolean;
}

const textOf = (t: LocalText | undefined) => (typeof t === "string" ? t : (t?.en ?? ""));

function isLocalText(v: unknown): v is LocalText {
  if (typeof v === "string") return v.trim().length > 0;
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.en === "string" && o.en.trim().length > 0 && (o.fr === undefined || typeof o.fr === "string");
}

const MAX_CHANGELOG = 10;

/**
 * The changelog of a manifest, newest first, at most 10 versions. Lenient: a malformed entry is dropped (the
 * changelog is only shown, a typo in it must never stop a module from installing).
 */
export function parseChangelog(raw: unknown): ChangelogEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ChangelogEntry[] = [];
  for (const e of raw) {
    const o = (e ?? {}) as Record<string, unknown>;
    if (typeof o.version !== "string" || !/^\d+(\.\d+)*/.test(o.version) || !Array.isArray(o.notes)) continue;
    const notes = o.notes.filter(isLocalText);
    if (notes.length && !out.some((x) => x.version === o.version)) out.push({ version: o.version, notes });
  }
  out.sort((a, b) => (isNewer(a.version, b.version) ? -1 : isNewer(b.version, a.version) ? 1 : 0));
  return out.length ? out.slice(0, MAX_CHANGELOG) : undefined;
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
  if (m.kind !== undefined && m.kind !== "cosmetic") throw bad("kind");
  if (m.kind === "cosmetic") {
    // A skin is only a stylesheet: nothing that runs, no tab in an Edge.
    if (m.target !== "island") throw bad("target");
    if (m.style === undefined) throw new Error(tr("a cosmetic needs a style", "un cosmétique demande un style"));
    if (m.hub !== undefined || m.view !== undefined || m.addonOf !== undefined)
      throw new Error(tr("a style package has only a stylesheet (no hub, view or addonOf)", "un style n'a qu'une feuille de style (ni hub, ni view, ni addonOf)"));
    if (m.slot !== undefined && !(STYLE_SLOTS as readonly unknown[]).includes(m.slot)) throw bad("slot");
    if (
      m.conflicts !== undefined &&
      (!Array.isArray(m.conflicts) ||
        m.conflicts.length > 32 ||
        m.conflicts.some((c) => typeof c !== "string" || !(ID_RE.test(c) || /^slot:(shape|material|effect)$/.test(c)) || c === m.id))
    )
      throw bad("conflicts");
  } else {
    if (m.target !== undefined) throw bad("target");
    if (m.slot !== undefined) throw bad("slot");
    if (m.conflicts !== undefined) throw bad("conflicts");
    if (m.hub === undefined && m.view === undefined) throw new Error(tr("manifest.json names neither hub nor view", "manifest.json n'indique ni hub ni view"));
  }
  if (m.addonOf !== undefined && (typeof m.addonOf !== "string" || !ID_RE.test(m.addonOf) || m.addonOf === m.id)) throw bad("addonOf");
  if (m.addonOfMin !== undefined && (m.addonOf === undefined || typeof m.addonOfMin !== "string" || !/^\d+(\.\d+)*/.test(m.addonOfMin)))
    throw bad("addonOfMin");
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
    addonOf: m.addonOf as string | undefined,
    addonOfMin: m.addonOfMin as string | undefined,
    kind: m.kind as ModuleManifest["kind"],
    target: m.target as ModuleManifest["target"],
    slot: m.slot as ModuleManifest["slot"],
    conflicts: m.conflicts as string[] | undefined,
    changelog: parseChangelog(m.changelog),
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

export function createStoreModule(options: StoreOptions): StoreModule {
  const opts = { ...options, dir: path.resolve(options.dir), dataDir: options.dataDir && path.resolve(options.dataDir) };
  const { log } = opts;
  const builtins = opts.builtins ?? {};
  const loaded = new Map<string, Loaded>();
  let ctx: ModuleContext | undefined;
  let hub: Hub | undefined;
  let watcher: fs.FSWatcher | undefined;
  let timer: NodeJS.Timeout | undefined;
  let scanning: Promise<StoreState> | undefined;
  let again = false;
  /** Installs and removals running: the folder watcher stays quiet, they rescan themselves. */
  let quiet = 0;
  const timers: NodeJS.Timeout[] = [];

  const doFetch = opts.catalog?.fetch ?? fetch;
  const userAgent = `RaidtechEdgeHub/${opts.hubVersion}`;
  let catalog: Catalog | undefined;
  const meta: { checkedAt?: number; checking?: boolean; error?: string } = {};
  /** "id@version" -> reason, from the catalogue. */
  let revoked = new Map<string, string>();
  const isRevoked = (l: Loaded) => !!l.manifest && revoked.has(`${l.manifest.id}@${l.manifest.version}`);
  const jobs = new Map<string, StoreJob>();
  const icons = new Map<string, { sha256: string; data: Buffer }>();
  const autoDone = new Set<string>();

  /** Is this module compatible with this hub? */
  const compat = (e: CatalogEntry): string | undefined => {
    try {
      parseManifest(e.manifest, opts.hubVersion);
      return undefined;
    } catch (err) {
      return (err as Error).message;
    }
  };

  /** Why an add-on cannot be installed now: its parent is missing or too old. */
  const parentReason = (addonOf: string | undefined, addonOfMin: string | undefined): string | undefined => {
    if (!addonOf) return undefined;
    const p = loaded.get(addonOf);
    const name = p?.info.name ?? catalog?.modules.find((x) => x.id === addonOf)?.manifest.name;
    const label = (typeof name === "string" ? name : name?.[getLang()] ?? name?.en) || addonOf;
    const version = p?.manifest?.version ?? p?.info.version;
    // Being uninstalled counts as gone: an add-on started now would land alone.
    if (!p || !version || jobs.get(addonOf)?.phase === "removing") return tr(`Requires ${label}`, `Demande ${label}`);
    if (addonOfMin && isNewer(addonOfMin, version)) return tr(`Update ${label} to ${addonOfMin}`, `Mets à jour ${label} en ${addonOfMin}`);
    return undefined;
  };

  /** A label for a module: its installed name, else its catalogue name, else its id. */
  const nameOf = (id: string): string => {
    const name = loaded.get(id)?.info.name ?? catalog?.modules.find((x) => x.id === id)?.manifest.name;
    return (typeof name === "string" ? name : name?.[getLang()] ?? name?.en) || id;
  };

  /** An add-on of `parent` with an install or update running (not failed), if any. */
  const addonJobOf = (parent: string): string | undefined => {
    for (const [id, job] of jobs) {
      if (job.phase === "error" || job.phase === "removing") continue;
      const addonOf = loaded.get(id)?.manifest?.addonOf ?? catalog?.modules.find((x) => x.id === id)?.manifest.addonOf;
      if (addonOf === parent) return id;
    }
    return undefined;
  };

  const catalogItem = (e: CatalogEntry): CatalogItem => {
    const l = loaded.get(e.id);
    const installed = l?.manifest?.version ?? l?.info.version;
    const reason = compat(e) ?? parentReason(e.manifest.addonOf, e.manifest.addonOfMin);
    return {
      id: e.id,
      name: e.manifest.name,
      version: e.version,
      description: e.manifest.description,
      author: e.manifest.author,
      verified: e.verified,
      // Its checksum in the URL: a new icon is a new address, never the old one from the cache.
      icon: e.manifest.icon ? `/m/${STORE_ID}/catalog-icon/${e.id}?v=${e.files[e.manifest.icon]?.sha256.slice(0, 12) ?? ""}` : undefined,
      size: totalSize(e),
      installed,
      update: !!installed && isNewer(e.version, installed),
      compatible: !reason,
      reason,
      addonOf: e.manifest.addonOf,
      kind: e.manifest.kind,
      target: e.manifest.target,
      slot: e.manifest.slot,
      conflicts: e.manifest.conflicts,
      changelog: e.manifest.changelog,
    };
  };

  /** Modules not installed whose settings are still in modules-data. */
  const keptData = (): string[] => {
    if (!opts.dataDir) return [];
    try {
      return fs
        .readdirSync(opts.dataDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && ID_RE.test(e.name) && !loaded.has(e.name) && !hub?.hasModule(e.name))
        .filter((e) => fs.readdirSync(path.join(opts.dataDir!, e.name)).length > 0)
        .map((e) => e.name);
    } catch {
      return [];
    }
  };

  const state = (): StoreState => ({
    packages: [...loaded.values()].map((l) => l.info).sort((a, b) => a.id.localeCompare(b.id)),
    catalog: catalog || meta.checking || meta.error ? { modules: catalog?.modules.map(catalogItem) ?? [], ...meta } : undefined,
    jobs: [...jobs.values()],
    data: keptData(),
  });
  const changed = () => ctx?.broadcast("changed", state());
  const setJob = (job: StoreJob | undefined, id: string) => {
    if (job) jobs.set(id, job);
    else jobs.delete(id);
    changed();
  };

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
      const withdrawn = revoked.get(`${manifest.id}@${manifest.version}`);
      if (withdrawn !== undefined) {
        const error = tr(`version withdrawn from the store${withdrawn ? `: ${withdrawn}` : ""}`, `version retirée du store${withdrawn ? ` : ${withdrawn}` : ""}`);
        log.warn(`module "${manifest.id}" v${manifest.version}: ${error}`);
        return { info: { ...fallbackInfo(manifest.id), name: manifest.name, version: manifest.version, error }, dir, manifest, stamp, revoked: true };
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
          source: fs.existsSync(path.join(dir, STORE_MARK)) ? "store" : "local",
          view: url(manifest.id, manifest.view),
          style: url(manifest.id, manifest.style),
          icon: url(manifest.id, manifest.icon),
          addonOf: manifest.addonOf,
          kind: manifest.kind,
          target: manifest.target,
          slot: manifest.slot,
          conflicts: manifest.conflicts,
        }
      : fallbackInfo(folder);

    // A skin runs nothing on the PC: no hub module, not even a stub (it is no Edge).
    if (manifest?.kind === "cosmetic") return { info, dir, manifest, stamp };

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
      // ".staging-…" / ".old-…": installs in progress.
      return (await fsp.readdir(opts.dir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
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
      if (current && current.stamp === stamp && !!current.revoked === isRevoked(current)) {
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

  /** Reads the catalogue. Never throws: the error goes in the state. */
  async function check(): Promise<StoreState> {
    if (meta.checking) return state();
    meta.checking = true;
    changed();
    try {
      const res = await doFetch(opts.catalog?.url ?? CATALOG_URL, {
        headers: { "User-Agent": userAgent, "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(tr(`GitHub answered ${res.status}`, `GitHub a répondu ${res.status}`));
      const next = parseCatalog(await res.json(), (m) => parseManifest(m, "9999.0.0"), (msg) => log.warn(msg));
      catalog = next;
      meta.checkedAt = Date.now();
      delete meta.error;
      icons.clear();
      const nextRevoked = new Map<string, string>();
      for (const r of next.revoked) for (const v of r.versions) nextRevoked.set(`${r.id}@${v}`, r.reason ?? "");
      const revocationsChanged = [...nextRevoked.keys()].join() !== [...revoked.keys()].join();
      revoked = nextRevoked;
      log.info(`catalogue read: ${next.modules.length} module(s)`);
      if (revocationsChanged) await rescan();
    } catch (err) {
      meta.error = tr(`Cannot read the store: ${(err as Error).message}`, `Impossible de lire le store : ${(err as Error).message}`);
      log.warn(`catalogue: ${(err as Error).message}`);
    } finally {
      meta.checking = false;
    }
    changed();
    if (catalog && opts.autoInstall) {
      for (const id of opts.autoInstall.ids) {
        if (autoDone.has(id)) continue;
        const e = catalog.modules.find((x) => x.id === id);
        if (loaded.has(id)) {
          // Already there (installed by hand meanwhile): nothing more to do, ever.
          autoDone.add(id);
          opts.autoInstall.done(id);
          continue;
        }
        if (!e || jobs.has(id) || compat(e)) continue;
        log.info(`installing "${id}" by itself (it was in use before it moved to the store)`);
        if (await install(id)) {
          autoDone.add(id);
          opts.autoInstall.done(id);
        }
      }
    }
    return state();
  }

  /** Stops a loaded module and forgets it (before its folder is replaced or removed). */
  async function unload(id: string) {
    const l = loaded.get(id);
    if (!l) return;
    loaded.delete(id);
    if (l.module) await hub?.removeModule(id);
  }

  const rmDir = (dir: string) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

  /** Downloads, checks and installs (or updates) a catalogue module. Never throws: returns false on failure. */
  async function install(id: string): Promise<boolean> {
    const e = catalog?.modules.find((x) => x.id === id);
    const staging = path.join(opts.dir, `.staging-${id}`);
    const target = path.join(opts.dir, id);
    quiet++;
    try {
      if (!e) throw new Error(tr("this Edge is not in the Store", "cet Edge n'est pas dans le Store"));
      const reason = compat(e) ?? parentReason(e.manifest.addonOf, e.manifest.addonOfMin);
      if (reason) throw new Error(reason);
      setJob({ id, phase: "downloading", progress: 0 }, id);
      rmDir(staging);
      let last = 0;
      await downloadModule(e, staging, doFetch, userAgent, (p) => {
        if (p - last >= 0.05 || p === 1) {
          last = p;
          setJob({ id, phase: "downloading", progress: p }, id);
        }
      });
      const got = parseManifest(JSON.parse(fs.readFileSync(path.join(staging, "manifest.json"), "utf8")), opts.hubVersion);
      if (got.id !== id) throw new Error(tr("the downloaded Edge is another one", "l'Edge téléchargé en est un autre"));
      fs.writeFileSync(path.join(staging, STORE_MARK), JSON.stringify({ commit: e.commit, version: e.version, installedAt: new Date().toISOString() }, null, 2));

      setJob({ id, phase: "installing" }, id);
      await unload(id);
      if (fs.existsSync(target)) {
        const old = path.join(opts.dir, `.old-${id}-${Date.now()}`);
        try {
          fs.renameSync(target, old);
          rmDir(old);
        } catch {
          rmDir(target); // something holds the folder: remove it in place
        }
      }
      try {
        fs.renameSync(staging, target);
      } catch {
        fs.cpSync(staging, target, { recursive: true, force: true });
        rmDir(staging);
      }
      log.info(`installed from the store: ${id} v${e.version}`);
      // The job stays until the module is loaded: while it runs, its parent cannot be uninstalled (see uninstall()).
      await rescan();
      jobs.delete(id);
      const l = loaded.get(id);
      if (l?.info.error) throw new Error(l.info.error);
      changed();
      return true;
    } catch (err) {
      rmDir(staging);
      const message = (err as Error).message ?? String(err);
      log.warn(`cannot install "${id}": ${message}`);
      setJob({ id, phase: "error", message: tr(`Cannot install: ${message}`, `Installation impossible : ${message}`) }, id);
      return false;
    } finally {
      quiet--;
    }
  }

  /** Removes an installed module's code. Its data in modules-data stays. */
  async function uninstall(id: string): Promise<StoreState> {
    const l = loaded.get(id);
    if (!l) throw new ModuleError(tr("this Edge is not installed", "cet Edge n'est pas installé"));
    // One of its add-ons is being installed or updated: removing the parent now would leave it alone.
    const busy = addonJobOf(id);
    if (busy) {
      const label = nameOf(busy);
      throw new ModuleError(tr(`Wait for ${label} to finish installing`, `Attends que ${label} ait fini de s'installer`));
    }
    quiet++;
    try {
      setJob({ id, phase: "removing" }, id);
      // Its add-ons leave with it (their data stays too).
      for (const a of [...loaded.values()].filter((x) => x.manifest?.addonOf === id)) {
        await unload(a.info.id);
        rmDir(a.dir);
        log.info(`uninstalled: ${a.info.id} (add-on of ${id}; its data stays in modules-data)`);
      }
      await unload(id);
      rmDir(l.dir);
      log.info(`uninstalled: ${id} (its data stays in modules-data)`);
      await restoreBuiltin(id);
    } catch (err) {
      setJob({ id, phase: "error", message: tr(`Cannot uninstall: ${(err as Error).message}`, `Désinstallation impossible : ${(err as Error).message}`) }, id);
      return state();
    } finally {
      quiet--;
    }
    jobs.delete(id);
    return rescan().then(() => {
      changed();
      return state();
    });
  }

  /** Deletes the settings of a module that is not installed. */
  function eraseData(id: string): StoreState {
    if (!opts.dataDir || !ID_RE.test(id)) throw new ModuleError(tr("unknown Edge", "Edge inconnu"));
    if (loaded.has(id) || hub?.hasModule(id))
      throw new ModuleError(tr("uninstall the Edge first", "désinstalle d'abord l'Edge"));
    rmDir(path.join(opts.dataDir, id));
    log.info(`data of "${id}" erased`);
    changed();
    return state();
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
      // hub.js files are CommonJS: say so, whatever package.json sits in a parent folder (a dev folder in a repo).
      const pkg = path.join(opts.dir, "package.json");
      try {
        if (!fs.existsSync(pkg)) fs.writeFileSync(pkg, '{ "type": "commonjs" }\n');
      } catch (err) {
        log.warn(`cannot write ${pkg}: ${(err as Error).message}`);
      }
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
      if (opts.catalog && opts.catalog.autoCheck !== false) {
        const auto = async () => {
          await check();
          // Failed (offline at start…): try again sooner than the usual 6 h.
          if (meta.error) timers.push(setTimeout(() => void auto(), RETRY_MS));
        };
        timers.push(setTimeout(() => void auto(), FIRST_CHECK_MS), setInterval(() => void check(), CHECK_EVERY_MS));
      }
      if (opts.watch === false) return;
      try {
        watcher = fs.watch(opts.dir, { recursive: true, persistent: false }, (_ev, file) => {
          if (quiet > 0 || String(file ?? "").startsWith(".")) return;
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
      for (const t of timers) clearTimeout(t);
      watcher?.close();
    },

    async handle(action, payload) {
      const id = (payload as Partial<StoreIdPayload> | undefined)?.id;
      const needId = () => {
        if (typeof id !== "string" || !ID_RE.test(id)) throw new ModuleError(tr("unknown Edge", "Edge inconnu"));
        if (jobs.get(id) && jobs.get(id)!.phase !== "error")
          throw new ModuleError(tr("this Edge is already being installed or removed", "cet Edge est déjà en cours d'installation ou de suppression"));
        jobs.delete(id);
        return id;
      };
      if (action === "list") return state();
      if (action === "check") return check();
      if (action === "install") {
        const want = needId();
        const e = catalog?.modules.find((x) => x.id === want);
        const reason = e && parentReason(e.manifest.addonOf, e.manifest.addonOfMin);
        if (reason) throw new ModuleError(reason);
        void install(want); // long: progress and errors arrive in "changed"
        return null;
      }
      if (action === "uninstall") return uninstall(needId());
      if (action === "erase-data") return eraseData(needId());
      if (action === "rescan") return rescan();
      if (action === "open-folder") {
        fs.mkdirSync(opts.dir, { recursive: true });
        spawn("explorer.exe", [opts.dir], { detached: true, stdio: "ignore" }).unref();
        return null;
      }
      throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
    },

    async http(subPath, _req, res) {
      const ic = /^\/catalog-icon\/([a-z0-9-]+)$/.exec(subPath);
      if (ic) {
        const e = catalog?.modules.find((x) => x.id === ic[1]);
        const file = e?.manifest.icon;
        const type = file ? TYPES[path.extname(file).toLowerCase()] : undefined;
        try {
          if (!e || !file || !type || type.startsWith("text/")) throw new Error("no icon");
          let cached = icons.get(e.id);
          if (!cached || cached.sha256 !== e.files[file]!.sha256) {
            cached = { sha256: e.files[file]!.sha256, data: await downloadFile(e, file, doFetch, userAgent) };
            icons.set(e.id, cached);
          }
          res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=3600" });
          res.end(cached.data);
        } catch {
          res.writeHead(404);
          res.end();
        }
        return true;
      }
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
