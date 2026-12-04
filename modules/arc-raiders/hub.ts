// PC side of the ARC Raiders Edge: downloads the map conditions schedule from MetaForge, keeps it (and the
// event pictures) in modules-data\arc-raiders, and keeps the region and favorites shared by every screen.
//
// MetaForge: https://metaforge.app/arc-raiders/api (free tier: 20 requests a minute, credit required, the
// endpoint may change: we cache and only ask every 30 minutes).
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { ARC_ID, ARC_REGIONS, type ArcEvent, type ArcRegion, type ArcState } from "./types.ts";

const API = "https://metaforge.app/api/arc-raiders/events-schedule";
/** Pictures are only fetched from there. */
const ICON_HOST = "static.metaforge.app";
const REFRESH_MS = 30 * 60_000;
/** After a failure, try again sooner. */
const RETRY_MS = 5 * 60_000;
/** Kept and sent to the Edge: the hour in progress and the next day. */
const AHEAD_MS = 26 * 3600_000;
const ICON_FILE = /^[a-z0-9][a-z0-9_.-]{0,80}\.(webp|png|jpe?g)$/i;

interface RawEvent {
  name?: unknown;
  map?: unknown;
  icon?: unknown;
  startTime?: unknown;
  endTime?: unknown;
}

interface Cache {
  region: ArcRegion;
  fetchedAt: number;
  events: (Omit<ArcEvent, "icon"> & { iconUrl: string | null })[];
}

interface Settings {
  region?: ArcRegion;
  favorites?: string[];
}

const isRegion = (v: unknown): v is ArcRegion => typeof v === "string" && (ARC_REGIONS as readonly string[]).includes(v);

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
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

/** The picture's file name, if it is one of MetaForge's (else no picture). */
function iconFile(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const file = path.posix.basename(u.pathname);
    return u.protocol === "https:" && u.hostname === ICON_HOST && ICON_FILE.test(file) ? file : null;
  } catch {
    return null;
  }
}

function parse(raw: unknown): Cache["events"] {
  const list = (raw as { data?: unknown })?.data;
  if (!Array.isArray(list)) throw new Error(tr("unexpected answer from MetaForge", "réponse inattendue de MetaForge"));
  const out: Cache["events"] = [];
  for (const e of list as RawEvent[]) {
    if (typeof e?.name !== "string" || typeof e.map !== "string") continue;
    const start = Number(e.startTime);
    const end = Number(e.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    out.push({ name: e.name.slice(0, 60), map: e.map.slice(0, 60), start, end, iconUrl: typeof e.icon === "string" ? e.icon : null });
  }
  return out.sort((a, b) => a.start - b.start || a.map.localeCompare(b.map));
}

export default function createArcRaidersModule(): HubModule {
  let ctx: ModuleContext;
  let settings: Required<Settings> = { region: "europe", favorites: [] };
  let cache: Cache | undefined;
  let error: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let inflight: Promise<void> | undefined;
  /** Picture file → its MetaForge URL (only these are served). */
  const icons = new Map<string, string>();

  const file = (name: string) => path.join(ctx.dir, name);

  function state(): ArcState {
    const now = Date.now();
    const all = cache?.region === settings.region ? cache.events : [];
    const events: ArcEvent[] = all
      .filter((e) => e.end > now && e.start < now + AHEAD_MS)
      .map(({ iconUrl, ...e }) => {
        const f = iconFile(iconUrl);
        return { ...e, icon: f ? `/m/${ARC_ID}/icon/${f}` : null };
      });
    const sorted = (k: "map" | "name") => [...new Set(all.map((e) => e[k]))].sort((a, b) => a.localeCompare(b));
    return {
      region: settings.region,
      favorites: settings.favorites,
      events,
      maps: sorted("map"),
      names: sorted("name"),
      fetchedAt: cache?.region === settings.region ? cache.fetchedAt : null,
      error,
    };
  }

  const push = () => ctx.broadcast("state", state());

  function remember(c: Cache) {
    for (const e of c.events) {
      const f = iconFile(e.iconUrl);
      if (f && e.iconUrl) icons.set(f, e.iconUrl);
    }
  }

  function fetchSchedule(): Promise<void> {
    if (inflight) return inflight;
    const region = settings.region;
    inflight = (async () => {
      try {
        const res = await fetch(`${API}?region=${encodeURIComponent(region)}`, {
          headers: { Accept: "application/json", "User-Agent": "RaidtechEdge-ARC/1.0" },
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`MetaForge: HTTP ${res.status}`);
        const events = parse(await res.json());
        if (!events.length) throw new Error(tr("MetaForge sent an empty schedule", "MetaForge a envoyé un planning vide"));
        if (region !== settings.region) return; // changed meanwhile: that one fetches its own
        cache = { region, fetchedAt: Date.now(), events };
        remember(cache);
        writeJson(file("schedule.json"), cache);
        error = null;
      } catch (err) {
        error = err instanceof Error && err.name === "TimeoutError"
          ? tr("MetaForge is not responding", "MetaForge ne répond pas")
          : err instanceof Error ? err.message : String(err);
        ctx.log.warn("schedule download failed:", error);
      } finally {
        inflight = undefined;
        // The region changed during the download: fetch the new one now.
        if (region !== settings.region) void fetchSchedule();
        else schedule();
        push();
      }
    })();
    return inflight;
  }

  /** Next download: every 30 minutes, sooner after a failure or when the schedule runs out. */
  function schedule() {
    clearTimeout(timer);
    let wait = error ? RETRY_MS : REFRESH_MS;
    if (cache) {
      const last = cache.events.at(-1)?.end ?? 0;
      if (last - Date.now() < 6 * 3600_000) wait = Math.min(wait, RETRY_MS);
    }
    timer = setTimeout(() => void fetchSchedule(), wait);
    timer.unref?.();
  }

  function saveSettings() {
    writeJson(file("settings.json"), settings);
  }

  async function serveIcon(name: string, res: ServerResponse): Promise<boolean> {
    const url = icons.get(name);
    if (!url) return false;
    const type = name.endsWith(".png") ? "image/png" : name.endsWith(".webp") ? "image/webp" : "image/jpeg";
    const local = file(path.join("icons", name));
    let body: Buffer | undefined;
    try {
      body = fs.readFileSync(local);
    } catch {
      const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
      if (!r?.ok) return false;
      body = Buffer.from(await r.arrayBuffer());
      if (body.length > 2 * 1024 * 1024) return false;
      fs.mkdirSync(path.dirname(local), { recursive: true });
      fs.writeFileSync(local, body);
    }
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=604800" });
    res.end(body);
    return true;
  }

  return {
    info: { id: ARC_ID, name: "ARC Raiders", version: "1.0.0" },

    start(context) {
      ctx = context;
      const saved = readJson<Settings>(file("settings.json"));
      if (saved) {
        if (isRegion(saved.region)) settings.region = saved.region;
        if (Array.isArray(saved.favorites)) settings.favorites = saved.favorites.filter((f) => typeof f === "string").slice(0, 100);
      }
      const c = readJson<Cache>(file("schedule.json"));
      if (c && isRegion(c.region) && Array.isArray(c.events)) {
        cache = c;
        remember(c);
      }
      const fresh = cache?.region === settings.region && Date.now() - cache.fetchedAt < REFRESH_MS;
      if (fresh) schedule();
      else void fetchSchedule();
    },

    stop() {
      clearTimeout(timer);
    },

    async handle(action, payload) {
      const p = (payload ?? {}) as Record<string, unknown>;
      switch (action) {
        case "state":
          return state();
        case "refresh":
          await fetchSchedule();
          return state();
        case "set-region": {
          if (!isRegion(p.region)) throw new ModuleError(tr("unknown region", "région inconnue"));
          if (p.region !== settings.region) {
            settings.region = p.region;
            saveSettings();
            push();
            void fetchSchedule();
          }
          return state();
        }
        case "favorite": {
          const key = p.key;
          if (typeof key !== "string" || !/^(map|event):.{1,60}$/.test(key))
            throw new ModuleError(tr("invalid favorite", "favori invalide"));
          const on = typeof p.on === "boolean" ? p.on : !settings.favorites.includes(key);
          settings.favorites = on
            ? [...settings.favorites.filter((f) => f !== key), key].slice(-100)
            : settings.favorites.filter((f) => f !== key);
          saveSettings();
          push();
          return state();
        }
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },

    async http(subPath: string, req: IncomingMessage, res: ServerResponse) {
      const m = /^\/icon\/([^/]+)$/.exec(subPath);
      if (!m || req.method !== "GET") return false;
      return serveIcon(decodeURIComponent(m[1]!), res);
    },
  };
}
