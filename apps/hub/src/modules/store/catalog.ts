/**
 * The catalogue of installable modules: catalog.json of the raidtech-edge-modules repository, written by its CI.
 * Every file of a module is downloaded from the commit the catalogue names (never a branch) and must match the
 * SHA-256 and size it gives. The download addresses are built here from the module id, the commit and the file
 * name: the catalogue never supplies a URL.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ModuleManifest } from "@raidtech/protocol";
import { tr } from "../../i18n.ts";

export const CATALOG_REPO = "raidoudou/raidtech-edge-modules";
export const CATALOG_URL = `https://raw.githubusercontent.com/${CATALOG_REPO}/main/catalog.json`;

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const FILE_RE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;
const MAX_FILES = 100;
const MAX_BYTES = 20 * 1024 * 1024;

export interface CatalogFile {
  sha256: string;
  size: number;
}

export interface CatalogEntry {
  id: string;
  version: string;
  verified: boolean;
  commit: string;
  files: Record<string, CatalogFile>;
  manifest: ModuleManifest;
}

export interface Revocation {
  id: string;
  versions: string[];
  reason?: string;
}

export interface Catalog {
  modules: CatalogEntry[];
  revoked: Revocation[];
}

/**
 * Checks catalog.json. A malformed module entry is dropped (logged through `warn`), the rest stays usable.
 * `checkManifest` validates an entry's manifest (structure only; compatibility is judged later).
 */
export function parseCatalog(raw: unknown, checkManifest: (m: unknown) => ModuleManifest, warn: (msg: string) => void = () => {}): Catalog {
  if (!raw || typeof raw !== "object") throw new Error(tr("the catalogue is not valid", "le catalogue n'est pas valide"));
  const c = raw as Record<string, unknown>;
  if (c.schema !== 1 || !Array.isArray(c.modules))
    throw new Error(tr("catalogue made for a newer Raidtech Edge Hub", "catalogue prévu pour un Raidtech Edge Hub plus récent"));

  const modules: CatalogEntry[] = [];
  for (const item of c.modules) {
    const e = (item ?? {}) as Record<string, unknown>;
    const id = typeof e.id === "string" ? e.id : "?";
    try {
      if (!ID_RE.test(id)) throw new Error("id");
      if (typeof e.commit !== "string" || !/^[0-9a-f]{40}$/.test(e.commit)) throw new Error("commit");
      if (!e.files || typeof e.files !== "object") throw new Error("files");
      const files: Record<string, CatalogFile> = {};
      let total = 0;
      for (const [name, f] of Object.entries(e.files as Record<string, unknown>)) {
        const file = (f ?? {}) as Record<string, unknown>;
        if (!FILE_RE.test(name) || name.split("/").includes("..") || name.startsWith(".")) throw new Error(`file ${name}`);
        if (typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256)) throw new Error(`sha256 of ${name}`);
        if (typeof file.size !== "number" || !Number.isInteger(file.size) || file.size < 0) throw new Error(`size of ${name}`);
        total += file.size;
        files[name] = { sha256: file.sha256, size: file.size };
      }
      if (Object.keys(files).length > MAX_FILES || total > MAX_BYTES) throw new Error("too big");
      const manifest = checkManifest(e.manifest);
      if (manifest.id !== id || manifest.version !== e.version) throw new Error("manifest id or version");
      if (!files["manifest.json"]) throw new Error("no manifest.json");
      for (const f of [manifest.hub, manifest.view, manifest.style, manifest.icon]) if (f && !files[f]) throw new Error(`missing ${f}`);
      modules.push({ id, version: manifest.version, verified: e.verified === true, commit: e.commit, files, manifest });
    } catch (err) {
      warn(`catalogue entry "${id}" ignored: ${(err as Error).message}`);
    }
  }

  const revoked: Revocation[] = [];
  if (Array.isArray(c.revoked)) {
    for (const r of c.revoked) {
      const o = (r ?? {}) as Record<string, unknown>;
      if (typeof o.id === "string" && Array.isArray(o.versions))
        revoked.push({ id: o.id, versions: o.versions.filter((v): v is string => typeof v === "string"), reason: typeof o.reason === "string" ? o.reason : undefined });
    }
  }
  return { modules, revoked };
}

/** Where a file of a module is downloaded from: the catalogue repository, at the entry's commit. */
export function fileUrl(entry: Pick<CatalogEntry, "id" | "commit">, file: string): string {
  const name = file.split("/").map(encodeURIComponent).join("/");
  return `https://raw.githubusercontent.com/${CATALOG_REPO}/${entry.commit}/modules/${entry.id}/${name}`;
}

/** Only these addresses are ever downloaded. */
export function isTrustedModuleUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      u.hostname === "raw.githubusercontent.com" &&
      new RegExp(`^/${CATALOG_REPO}/[0-9a-f]{40}/modules/[a-z0-9-]+/`).test(u.pathname) &&
      !u.pathname.split("/").includes("..")
    );
  } catch {
    return false;
  }
}

export const totalSize = (e: CatalogEntry) => Object.values(e.files).reduce((n, f) => n + f.size, 0);

/** Downloads one file and checks it. */
export async function downloadFile(entry: CatalogEntry, name: string, doFetch: typeof fetch, userAgent: string): Promise<Buffer> {
  const url = fileUrl(entry, name);
  if (!isTrustedModuleUrl(url)) throw new Error(tr("download address refused", "adresse de téléchargement refusée"));
  const res = await doFetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(tr(`${name}: download refused (${res.status})`, `${name} : téléchargement refusé (${res.status})`));
  const data = Buffer.from(await res.arrayBuffer());
  const want = entry.files[name]!;
  if (data.length !== want.size) throw new Error(tr(`${name}: incomplete file`, `${name} : fichier incomplet`));
  if (createHash("sha256").update(data).digest("hex") !== want.sha256)
    throw new Error(tr(`${name}: SHA-256 checksum mismatch`, `${name} : empreinte SHA-256 différente`));
  return data;
}

/** Downloads every file of a module into `dir` (created), checking each one. */
export async function downloadModule(
  entry: CatalogEntry,
  dir: string,
  doFetch: typeof fetch,
  userAgent: string,
  onProgress: (fraction: number) => void,
): Promise<void> {
  const total = totalSize(entry) || 1;
  let done = 0;
  fs.mkdirSync(dir, { recursive: true });
  for (const name of Object.keys(entry.files)) {
    const data = await downloadFile(entry, name, doFetch, userAgent);
    const target = path.join(dir, ...name.split("/"));
    if (!path.resolve(target).startsWith(path.resolve(dir) + path.sep)) throw new Error(`file ${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    done += data.length;
    onProgress(Math.min(1, done / total));
  }
}
