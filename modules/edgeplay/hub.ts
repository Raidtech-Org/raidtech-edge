// PC side of EdgePlay: lists the installed Steam and Epic games, launches them (or brings an open one to the
// front), follows which game runs and for how long, and serves the cover art it found itself.
//
// Our data stays in ctx.dir: state.json (favorites, hidden, sort, playtime of our own sessions) and art\ (Epic
// covers). Nothing is ever written to Steam's or Epic's files. The Edge only sends game ids: the hub looks the id up
// in its own scan and never runs anything else.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { readEpic } from "./epic.ts";
import { FrontHelper } from "./front.ts";
import { parseSaved, pickSurprise, sortGames, toViews, trackRunning, type Saved } from "./library.ts";
import { readSteam, steamPaths, steamRunningAppId } from "./steam.ts";
import { EDGEPLAY_ID, type EdgePlayState, type Game, type Running, type SortBy } from "./types.ts";

const POLL_MS = 5000;
const RESCAN_DEBOUNCE_MS = 2000;
/** Games start slowly: how long to wait for the window of a game we just launched. */
const RAISE_WAIT_MS = 30_000;
const ART_ROUTE = /^\/art\/([a-f0-9]{40})\.(jpg|png)$/;
const SORTS: SortBy[] = ["recent", "playtime", "name"];

export interface Deps {
  /** Every installed game (Steam + Epic). Epic art is cached in `artDir`. */
  scan(artDir: string): Promise<Game[]>;
  /** The appid Steam says is running, or null. */
  steamRunning(): Promise<string | null>;
  front: Pick<FrontHelper, "focus" | "snap" | "raise" | "running" | "warm" | "close">;
  /** Opens a launcher URI the way the shell does. */
  open(uri: string): void;
  now(): number;
  /** Folders whose changes mean the library changed (missing ones are skipped). Asked after each scan. */
  watchDirs(games: Game[]): string[];
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function defaultOpen(uri: string) {
  const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", uri], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", () => {});
  child.unref();
}

const invalid = () => new ModuleError(tr("Invalid request", "Requête invalide"));
const gone = () => new ModuleError(tr("This game is no longer installed", "Ce jeu n'est plus installé"));

export function createEdgePlay(overrides: Partial<Deps> = {}): HubModule {
  let ctx: ModuleContext;
  /** Steam folder found by the default scan, so a library with no game yet is still watched. */
  let steamRoot: string | undefined;

  const defaults: Omit<Deps, "front"> = {
    async scan(artDir) {
      const paths = await steamPaths().catch(() => null);
      steamRoot = paths?.steamPath;
      const [steam, epic] = await Promise.all([
        readSteam(paths).catch((err) => (ctx.log.warn("Steam scan failed:", String(err)), [] as Game[])),
        readEpic(artDir).catch((err) => (ctx.log.warn("Epic scan failed:", String(err)), [] as Game[])),
      ]);
      return [...steam, ...epic];
    },
    steamRunning: steamRunningAppId,
    open: defaultOpen,
    now: Date.now,
    watchDirs(games) {
      const out = new Set<string>();
      if (steamRoot) out.add(path.join(steamRoot, "steamapps"));
      for (const g of games) if (g.source === "steam") out.add(path.dirname(path.dirname(g.installDir)));
      const programData = process.env.ProgramData;
      if (programData) out.add(path.join(programData, "Epic", "EpicGamesLauncher", "Data", "Manifests"));
      return [...out];
    },
  };
  // A real FrontHelper (PowerShell) only when none is injected: tests always inject theirs.
  const deps: Deps = { ...defaults, ...overrides, front: overrides.front ?? new FrontHelper() };

  let saved: Saved = parseSaved(undefined);
  let games: Game[] = [];
  let scannedAt = 0;
  let signature = "";
  let ready: Promise<void> = Promise.resolve();
  let scanning: Promise<void> | undefined;
  let again = false;
  let stopped = true;

  let pollTimer: NodeJS.Timeout | undefined;
  let polling = false;
  let firstPoll = true;

  let debounce: NodeJS.Timeout | undefined;
  const watchers = new Map<string, fs.FSWatcher>();

  /** Served art: sha1(file) → file. Only files found by our own scans are in it. */
  const art = new Map<string, string>();

  const stateFile = () => path.join(ctx.dir, "state.json");
  const artDir = () => path.join(ctx.dir, "art");

  function artUrl(file: string): string | undefined {
    const ext = path.extname(file).toLowerCase();
    const kind = ext === ".jpg" || ext === ".jpeg" ? "jpg" : ext === ".png" ? "png" : undefined;
    if (!kind) return undefined;
    const key = createHash("sha1").update(file).digest("hex");
    art.set(key, file);
    return `/m/${EDGEPLAY_ID}/art/${key}.${kind}`;
  }

  function snapshot(): EdgePlayState {
    const views = toViews(games, saved, artUrl);
    return {
      games: sortGames(views, saved.sort, saved.current?.id),
      sort: saved.sort,
      running: saved.current ?? null,
      scannedAt,
    };
  }

  function save() {
    try {
      writeJson(stateFile(), saved);
    } catch (err) {
      ctx.log.warn("could not save state.json:", String(err));
    }
  }

  /** Saves and tells the Edge. */
  function commit(): EdgePlayState {
    save();
    const s = snapshot();
    ctx.broadcast("changed", s);
    return s;
  }

  function syncWatchers() {
    if (stopped) return;
    let wanted: string[] = [];
    try {
      wanted = deps.watchDirs(games).filter(isDir);
    } catch (err) {
      ctx.log.warn("watch folders failed:", String(err));
    }
    const keys = new Map(wanted.map((d) => [path.normalize(d).toLowerCase(), d]));
    for (const [key, w] of watchers) {
      if (!keys.has(key)) {
        w.close();
        watchers.delete(key);
      }
    }
    for (const [key, dir] of keys) {
      if (watchers.has(key)) continue;
      try {
        const w = fs.watch(dir, () => {
          clearTimeout(debounce);
          debounce = setTimeout(() => void rescan(), RESCAN_DEBOUNCE_MS);
          debounce.unref?.();
        });
        w.on("error", () => {
          w.close();
          watchers.delete(key);
        });
        watchers.set(key, w);
      } catch (err) {
        ctx.log.warn(`cannot watch ${dir}:`, String(err));
      }
    }
  }

  async function scanOnce() {
    try {
      games = await deps.scan(artDir());
    } catch (err) {
      ctx.log.warn("library scan failed:", String(err));
    }
    scannedAt = deps.now();
    syncWatchers();
    const s = snapshot();
    const sig = JSON.stringify(s.games);
    if (sig !== signature) {
      signature = sig;
      ctx.broadcast("changed", s);
    }
  }

  /** Scans now; a call during a scan makes it run once more after it (the library may have changed since). */
  function rescan(): Promise<void> {
    if (scanning) {
      again = true;
      return scanning;
    }
    scanning = (async () => {
      try {
        do {
          again = false;
          await scanOnce();
        } while (again && !stopped);
      } finally {
        scanning = undefined;
      }
    })();
    return scanning;
  }

  /** Steam's id first (the poll is the truth, a game started from Steam counts), else an Epic game by its folder. */
  async function detectRunning(): Promise<string | null> {
    const appid = await deps.steamRunning().catch(() => null);
    if (appid) return `steam:${appid}`;
    const epic = games.filter((g) => g.source === "epic" && g.installDir);
    if (epic.length === 0) return null;
    const i = await deps.front.running(epic.map((g) => g.installDir)).catch(() => -1);
    return i >= 0 ? (epic[i]?.id ?? null) : null;
  }

  async function poll() {
    if (polling || stopped) return;
    polling = true;
    try {
      await ready;
      const id = await detectRunning();
      if (stopped) return;
      const before = saved.current;
      const now = deps.now();
      let base = saved;
      // A session left over from before the hub stopped, whose game no longer runs: we do not know when it
      // really ended, so it earns no playtime. It only counts as the last time played.
      if (firstPoll && before && before.id !== id) {
        const { current: _stale, ...rest } = saved;
        base = {
          ...rest,
          sessions: {
            ...saved.sessions,
            [before.id]: { lastPlayed: before.since, playtimeMin: saved.sessions[before.id]?.playtimeMin ?? 0 },
          },
        };
      }
      firstPoll = false;
      const next = trackRunning(base, id, now);
      if (next.changed || base !== saved) {
        saved = next.saved;
        commit();
      }
      if (before?.id !== saved.current?.id || before?.since !== saved.current?.since) {
        ctx.broadcast("running", (saved.current ?? null) satisfies Running | null);
      }
    } catch (err) {
      ctx.log.warn("running poll failed:", String(err));
    } finally {
      polling = false;
    }
  }

  async function launch(game: Game) {
    const match = { dirs: [game.installDir] };
    const found = await deps.front.focus(match);
    if (found !== "closed") return; // its window is in front now (or Windows refused: never start it twice)
    await deps.front.snap().catch((err) => ctx.log.warn("window snapshot failed:", String(err)));
    try {
      deps.open(game.launch);
    } catch (err) {
      ctx.log.warn(`cannot start ${game.id}:`, String(err));
      throw new ModuleError(tr("Could not start the game", "Impossible de lancer le jeu"));
    }
    deps.front.raise(match, RAISE_WAIT_MS).catch((err) => ctx.log.info("no window to raise:", String(err)));
  }

  function request(payload: unknown): Record<string, unknown> {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw invalid();
    return payload as Record<string, unknown>;
  }

  async function knownGame(payload: unknown): Promise<{ game: Game; p: Record<string, unknown> }> {
    const p = request(payload);
    if (typeof p.id !== "string") throw invalid();
    await ready;
    const game = games.find((g) => g.id === p.id);
    if (!game) throw gone();
    return { game, p };
  }

  function art404(res: ServerResponse) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return true;
  }

  return {
    info: { id: EDGEPLAY_ID, name: "EdgePlay", version: "0.1.0" },

    start(context) {
      ctx = context;
      stopped = false;
      firstPoll = true;
      saved = parseSaved(readJson(stateFile()));
      deps.front.warm();
      ready = rescan();
      pollTimer = setInterval(() => void poll(), POLL_MS);
      pollTimer.unref?.();
    },

    async stop() {
      stopped = true;
      clearInterval(pollTimer);
      clearTimeout(debounce);
      for (const w of watchers.values()) w.close();
      watchers.clear();
      deps.front.close();
    },

    async handle(action, payload) {
      switch (action) {
        case "state":
          await ready;
          return snapshot();
        case "refresh":
          await ready;
          await rescan();
          return snapshot();
        case "launch": {
          const { game } = await knownGame(payload);
          await launch(game);
          return null;
        }
        case "favorite":
        case "hide": {
          const { game, p } = await knownGame(payload);
          if (typeof p.value !== "boolean") throw invalid();
          const key = action === "favorite" ? "favorites" : "hidden";
          saved = { ...saved, [key]: { ...saved[key], [game.id]: p.value } };
          return commit();
        }
        case "sort": {
          const p = request(payload);
          if (!SORTS.includes(p.by as SortBy)) throw invalid();
          saved = { ...saved, sort: p.by as SortBy };
          return commit();
        }
        case "surprise": {
          await ready;
          const id = pickSurprise(toViews(games, saved, artUrl), deps.now(), saved.current?.id);
          return { id: id ?? null };
        }
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },

    async http(subPath: string, req: IncomingMessage, res: ServerResponse) {
      if (!subPath.startsWith("/art/")) return false;
      const m = req.method === "GET" ? ART_ROUTE.exec(subPath) : null;
      const file = m ? art.get(m[1]!) : undefined;
      // The extension must match the kind the key was registered under.
      if (!m || !file || !/\.(jpe?g|png)$/i.test(file) || (/\.png$/i.test(file) ? "png" : "jpg") !== m[2]) return art404(res);
      let body: Buffer;
      try {
        body = await fs.promises.readFile(file);
      } catch {
        return art404(res);
      }
      res.writeHead(200, {
        "Content-Type": m[2] === "png" ? "image/png" : "image/jpeg",
        "Cache-Control": "max-age=86400",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(body);
      return true;
    },
  };
}

export default function createEdgePlayModule(): HubModule {
  return createEdgePlay();
}
