import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UPDATE_ID, type HubReleaseNotes, type HubUpdateState } from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";

/** Public repository whose GitHub releases carry RaidtechEdgeHub.exe. */
export const REPO = "raidoudou/raidtech-edge";
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const LIST_URL = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
/** Versions of notes shown at most when several releases were skipped. */
const MAX_NOTES = 10;
const ASSET_NAME = "raidtechedgehub.exe";
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 15_000;
/** If the hub is still alive this long after starting the installer, something went wrong. */
const INSTALL_TIMEOUT_MS = 90_000;

export interface UpdateOptions {
  current: string;
  /** Whether this copy can replace itself; otherwise `reason` says why (in the current language). */
  canInstall: boolean;
  reason?(): string;
  /** Starts the downloaded installer, detached from the hub (it stops the hub, installs, restarts). */
  launch(file: string): Promise<boolean>;
  /** Where downloads go. Default: %TEMP%\RaidtechEdgeHub-update. */
  downloadDir?: string;
  fetch?: typeof fetch;
  /** Automatic checks (start + every 6 h). Default true. */
  autoCheck?: boolean;
}

interface Release {
  version: string;
  asset?: { url: string; size: number; sha256?: string };
  notes?: HubReleaseNotes;
}

interface GitHubRelease {
  tag_name?: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name?: string; browser_download_url?: string; size?: number; digest?: string | null }[];
}

const FR_BLOCK = /<!--\s*fr\s*\r?\n([\s\S]*?)-->/i;
/** The French as a folded section shown on GitHub (releases 0.16.8 to 0.16.15). */
const FR_DETAILS = /<details>\s*<summary>\s*Fran[çc]ais\s*<\/summary>([\s\S]*?)<\/details>/i;

/**
 * A release body -> its English text (as shown on GitHub) and the French one, hidden in
 * `<!-- fr … -->` or folded in `<details><summary>Français</summary> … </details>`.
 */
export function splitNotes(version: string, body: string | null | undefined): HubReleaseNotes {
  const text = (body ?? "").replace(/\r\n/g, "\n");
  const block = FR_BLOCK.test(text) ? FR_BLOCK : FR_DETAILS;
  const fr = block.exec(text)?.[1]?.trim();
  return { version, en: text.replace(block, "").trim(), ...(fr ? { fr } : {}) };
}

/** "v1.10.2" -> [1, 10, 2]; anything after the numbers (-beta…) is ignored. */
export function parseVersion(v: string): number[] {
  const m = /^v?(\d+(?:\.\d+)*)/.exec(v.trim());
  return m ? m[1]!.split(".").map(Number) : [];
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a.length) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

/** Only accept a download from this repository's releases on github.com. */
export function isTrustedAssetUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "github.com" && u.pathname.startsWith(`/${REPO}/releases/download/`);
  } catch {
    return false;
  }
}

/**
 * Removes the installers downloaded for earlier updates (one folder per version, the size of the hub each), all but
 * `keep`. One that is still in use (the installer that just started this hub) stays until the next time.
 */
export function cleanDownloads(dir: string, keep?: string) {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return; // never downloaded anything
  }
  for (const name of names) {
    if (name === keep) continue;
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch {
      /* in use: next time */
    }
  }
}

export function createUpdateModule(opts: UpdateOptions): HubModule {
  const doFetch = opts.fetch ?? fetch;
  const dir = opts.downloadDir ?? path.join(os.tmpdir(), "RaidtechEdgeHub-update");
  let ctx: ModuleContext | undefined;
  let release: Release | undefined;
  let timers: NodeJS.Timeout[] = [];
  let busy = false;
  const state: HubUpdateState = {
    current: opts.current,
    available: false,
    canInstall: opts.canInstall,
    phase: "idle",
  };

  /** The state with texts in the current language. */
  const current = () => {
    if (!opts.canInstall) state.reason = opts.reason?.();
    return state;
  };

  const set = (patch: Partial<HubUpdateState>) => {
    Object.assign(state, patch);
    current();
    if (state.phase !== "downloading") delete state.progress;
    if (state.phase !== "error") delete state.message;
    if (!state.notes?.length) delete state.notes;
    if (!state.currentNotes) delete state.currentNotes;
    ctx?.broadcast("state", state);
  };

  const headers = { "User-Agent": `RaidtechEdgeHub/${opts.current}`, Accept: "application/vnd.github+json" };

  async function fetchLatest(): Promise<Release | undefined> {
    const res = await doFetch(LATEST_URL, { headers, signal: AbortSignal.timeout(15_000) });
    if (res.status === 404) return undefined; // nothing published yet
    if (!res.ok) throw new Error(tr(`GitHub answered ${res.status}`, `GitHub a répondu ${res.status}`));
    const data = (await res.json()) as GitHubRelease;
    if (!data.tag_name) throw new Error(tr("Unexpected answer from GitHub", "Réponse GitHub inattendue"));
    const a = data.assets?.find((x) => x.name?.toLowerCase() === ASSET_NAME);
    const sha256 = a?.digest?.startsWith("sha256:") ? a.digest.slice(7).toLowerCase() : undefined;
    const version = data.tag_name.replace(/^v/i, "");
    return {
      version,
      asset: a?.browser_download_url ? { url: a.browser_download_url, size: a.size ?? 0, sha256 } : undefined,
      notes: splitNotes(version, data.body),
    };
  }

  /**
   * Notes of every published version between this one and `latest`, newest first, so skipped
   * releases are not missed (falls back to the latest release's own notes if the list fails),
   * and the notes of the running version.
   */
  async function fetchNotes(latest: Release, available: boolean): Promise<{ notes?: HubReleaseNotes[]; currentNotes?: HubReleaseNotes }> {
    const fallback = available && latest.notes ? [latest.notes] : undefined;
    const sameAsCurrent = (v: string) => !isNewer(v, opts.current) && !isNewer(opts.current, v);
    if (sameAsCurrent(latest.version)) return { currentNotes: latest.notes };
    try {
      const res = await doFetch(LIST_URL, { headers, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return { notes: fallback };
      const list = (await res.json()) as GitHubRelease[];
      if (!Array.isArray(list)) return { notes: fallback };
      const all = list
        .filter((r) => r.tag_name && !r.draft && !r.prerelease)
        .map((r) => splitNotes(r.tag_name!.replace(/^v/i, ""), r.body));
      const notes = available
        ? all
            .filter((n) => isNewer(n.version, opts.current) && !isNewer(n.version, latest.version))
            .sort((a, b) => (isNewer(a.version, b.version) ? -1 : isNewer(b.version, a.version) ? 1 : 0))
            .slice(0, MAX_NOTES)
        : [];
      return { notes: notes.length ? notes : fallback, currentNotes: all.find((n) => sameAsCurrent(n.version)) };
    } catch {
      return { notes: fallback };
    }
  }

  async function check(manual: boolean) {
    if (busy) return state;
    busy = true;
    if (manual) set({ phase: "checking" });
    try {
      release = await fetchLatest();
      const latest = release?.version;
      const available = !!latest && isNewer(latest, opts.current);
      if (available) ctx?.log.info(`update available: ${latest}`);
      const { notes, currentNotes } = release ? await fetchNotes(release, available) : {};
      set({ phase: "idle", latest, available, checkedAt: Date.now(), notes, currentNotes });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx?.log.warn(`update check failed: ${message}`);
      // A failed background check stays quiet; a check asked from the Edge shows the error.
      set(manual ? { phase: "error", message: tr(`Cannot check: ${message}`, `Vérification impossible : ${message}`) } : { phase: "idle" });
    } finally {
      busy = false;
    }
    return state;
  }

  async function download(asset: NonNullable<Release["asset"]>, version: string): Promise<string> {
    if (!isTrustedAssetUrl(asset.url)) throw new Error(tr("Download address refused", "Adresse de téléchargement refusée"));
    const res = await doFetch(asset.url, { headers: { "User-Agent": headers["User-Agent"] }, signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok || !res.body) throw new Error(tr(`download refused (${res.status})`, `téléchargement refusé (${res.status})`));
    const total = asset.size || Number(res.headers.get("content-length")) || 0;

    const folder = version.replace(/[^\w.-]/g, "_");
    const versionDir = path.join(dir, folder);
    cleanDownloads(dir, folder);
    fs.mkdirSync(versionDir, { recursive: true });
    const file = path.join(versionDir, "RaidtechEdgeHub.exe");
    const part = `${file}.part`;
    const out = fs.createWriteStream(part);
    const hash = createHash("sha256");
    let received = 0;
    let lastPct = -1;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
        received += value.length;
        if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
        const pct = total ? Math.floor((received / total) * 100) : 0;
        if (pct !== lastPct && pct % 5 === 0) {
          lastPct = pct;
          set({ phase: "downloading", progress: Math.min(1, pct / 100) });
        }
      }
    } finally {
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    }

    try {
      if (asset.size && received !== asset.size) throw new Error(tr("incomplete file", "fichier incomplet"));
      if (asset.sha256 && hash.digest("hex") !== asset.sha256) throw new Error(tr("SHA-256 checksum mismatch", "empreinte SHA-256 différente"));
      const head = Buffer.alloc(2);
      const fd = fs.openSync(part, "r");
      fs.readSync(fd, head, 0, 2, 0);
      fs.closeSync(fd);
      if (head.toString("latin1") !== "MZ") throw new Error(tr("not a Windows program", "ce n'est pas un programme Windows"));
    } catch (err) {
      fs.rmSync(part, { force: true });
      throw err;
    }
    fs.renameSync(part, file);
    return file;
  }

  /** Never throws: progress and errors are reported through the state. */
  async function install() {
    busy = true;
    try {
      if (!release?.asset || !state.available) {
        release = await fetchLatest();
        const latest = release?.version;
        set({ latest, available: !!latest && isNewer(latest, opts.current), checkedAt: Date.now() });
      }
      if (!release || !state.available) throw new Error(tr("Raidtech Edge Hub is already up to date", "Raidtech Edge Hub est déjà à jour"));
      if (!release.asset) throw new Error(tr(`version ${release.version} has no RaidtechEdgeHub.exe`, `la version ${release.version} ne contient pas RaidtechEdgeHub.exe`));

      set({ phase: "downloading", progress: 0 });
      const file = await download(release.asset, release.version);
      ctx?.log.info(`update ${release.version} downloaded to ${file}, starting the installer`);
      set({ phase: "installing" });
      if (!(await opts.launch(file))) throw new Error(tr("cannot start the installer", "impossible de lancer l'installation"));
      // The installer stops this hub and starts the new one. Still here after a while: it failed.
      timers.push(
        setTimeout(() => {
          if (state.phase === "installing") set({ phase: "error", message: tr("The installation did not happen (see hub.log)", "L'installation ne s'est pas faite (voir hub.log)") });
        }, INSTALL_TIMEOUT_MS),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx?.log.warn(`update failed: ${message}`);
      set({ phase: "error", message: tr(`Cannot update: ${message}`, `Mise à jour impossible : ${message}`) });
    } finally {
      busy = false;
    }
  }

  return {
    info: { id: UPDATE_ID, name: "Updates", version: "0.1.0" },

    start(context) {
      ctx = context;
      if (opts.autoCheck === false) return;
      // The installed copy is the one that downloads: what is left there is from the update that brought this version.
      const auto = () => {
        if (opts.canInstall && !busy && state.phase === "idle") cleanDownloads(dir);
        void check(false);
      };
      timers.push(setTimeout(auto, FIRST_CHECK_MS), setInterval(auto, CHECK_EVERY_MS));
    },

    stop() {
      for (const t of timers) clearTimeout(t);
      timers = [];
    },

    async handle(action) {
      switch (action) {
        case "state":
          return current();
        case "check":
          return check(true);
        case "install":
          if (!opts.canInstall) throw new ModuleError(opts.reason?.() ?? tr("Automatic update unavailable", "Mise à jour automatique indisponible"));
          if (busy || state.phase === "installing") throw new ModuleError(tr("An update is already running", "Une mise à jour est déjà en cours"));
          void install(); // long: progress and errors arrive as "state" events
          return null;
        default:
          throw new ModuleError(`unknown action "${action}"`);
      }
    },
  };
}
