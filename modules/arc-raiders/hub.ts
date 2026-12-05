// PC side of the ARC Raiders Edge: downloads the map conditions schedule, keeps it (and the event pictures) in
// modules-data\arc-raiders, and keeps the region and favorites shared by every screen.
//
// Sources, in order:
// - Embark, https://arcraiders.com/external-api/map-conditions (what their Stream Deck plugin reads: every region
//   at once, about a day and a half ahead, official icons).
// - ARC Tracker, https://arctracker.io/api/map-events?region=… (the next 24 hours by UTC hour, with the game's
//   names in every language and minor/major). Public, not in their API docs: it may change. Also read once a
//   day for the conditions' and maps' names in French.
// - MetaForge, https://metaforge.app/api/arc-raiders/events-schedule?region=… (about a day and a half), when ARC
//   Tracker fails too. Free tier: 20 requests a minute, credit required.
// We only ask every 30 minutes and keep the last schedule.
//
// It also keeps the live raid link with the game (./gamelink.ts) while the hub runs.
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getLang, onLangChange, tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { ACTIONS, createGameLink, type ArcAction } from "./gamelink.ts";
import { ARC_ID, ARC_REGIONS, type ArcChoice, type ArcEvent, type ArcRegion, type ArcSource, type ArcState } from "./types.ts";

const EMBARK = "https://arcraiders.com/external-api/map-conditions";
const ARCTRACKER = "https://arctracker.io/api/map-events";
const METAFORGE = "https://metaforge.app/api/arc-raiders/events-schedule";
/** Pictures are only fetched from there (prefix of the file name we serve them under). */
const ICON_HOSTS: Record<string, string> = { "arcraiders.com": "ek", "cdn.arctracker.io": "at", "static.metaforge.app": "mf" };
const REFRESH_MS = 30 * 60_000;
/** After a failure, try again sooner. */
const RETRY_MS = 5 * 60_000;
const HOUR = 3600_000;
/** Kept and sent to the Edge: the hour in progress and the next day. */
const AHEAD_MS = 26 * HOUR;
const ICON_FILE = /^(ek|at|mf)-[a-z0-9][a-z0-9_.-]{0,80}\.(svg|webp|png|jpe?g)$/i;
const UA = "RaidtechEdge-ARC/1.2";
/** Names learnt from ARC Tracker are read again after this long. */
const LABELS_MS = 24 * HOUR;

/** A condition in one hour, whatever the source. */
interface Slot {
  name: string;
  mapId: string;
  start: number;
  end: number;
  iconUrl: string | null;
}

interface Cache {
  region: ArcRegion;
  source: ArcSource;
  fetchedAt: number;
  events: Slot[];
}

/** Names in the game's languages and categories, learnt from ARC Tracker (kept for when MetaForge is used). */
interface Labels {
  /** When ARC Tracker last answered. */
  at?: number;
  events: Record<string, { fr?: string; category?: "major" | "minor"; icon?: string }>;
  maps: Record<string, { en?: string; fr?: string }>;
}

interface Settings {
  region?: ArcRegion;
  favorites?: string[];
}

/** What we know without ARC Tracker (from its data, December 2026). */
const BASE_LABELS: Labels = {
  maps: {
    "dam-battleground": { en: "Dam Battlegrounds", fr: "Champ de bataille du Barrage" },
    "the-spaceport": { en: "Spaceport", fr: "Port spatial" },
    "buried-city": { en: "Buried City", fr: "Ville enfouie" },
    "blue-gate": { en: "Blue Gate", fr: "Portail bleu" },
    "stella-montis": { en: "Stella Montis", fr: "Stella Montis" },
    "riven-tides": { en: "Riven Tides", fr: "Riven Tides" },
    "pendola-pass": { en: "Pendola Pass", fr: "Pendola Pass" },
  },
  events: {
    "Night Raid": { fr: "Raid nocturne", category: "major" },
    "Close Scrutiny": { fr: "Examen minutieux", category: "major" },
    Hurricane: { fr: "Ouragan", category: "major" },
    "ARC Frigate": { fr: "Frégate ARC", category: "major" },
    "Electromagnetic Storm": { fr: "Tempête électromagnétique", category: "major" },
    "Cold Snap": { fr: "Vague de froid", category: "major" },
    "Locked Gate": { fr: "Portail verrouillé", category: "major" },
    "Hidden Bunker": { fr: "Bunker caché", category: "major" },
    Matriarch: { fr: "Matriarche", category: "minor" },
    Harvester: { fr: "Récolteur", category: "minor" },
    "Husk Graveyard": { fr: "Cimetière d'épaves", category: "minor" },
    "Uncovered Caches": { fr: "Caches de raider", category: "minor" },
    "Launch Tower Loot": { fr: "Butin de la tour de lancement", category: "minor" },
    "Bird City": { fr: "Cité des Oiseaux", category: "minor" },
    Redirection: { fr: "Redirection", category: "minor" },
  },
};

/** Embark's and MetaForge's map names → ARC Tracker's ids (the others are the name in lower case with dashes). */
const MAP_IDS: Record<string, string> = {
  Dam: "dam-battleground",
  "Dam Battlegrounds": "dam-battleground",
  Spaceport: "the-spaceport",
  "The Blue Gate": "blue-gate",
};
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const mapIdOf = (name: string) => MAP_IDS[name] ?? slug(name);

const isRegion = (v: unknown): v is ArcRegion => typeof v === "string" && (ARC_REGIONS as readonly string[]).includes(v);
const str = (v: unknown, max = 60) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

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

/** The name we serve a picture under, if it comes from one of the two sources (else no picture). */
function iconFile(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const prefix = ICON_HOSTS[u.hostname];
    const file = `${prefix}-${path.posix.basename(u.pathname)}`;
    return u.protocol === "https:" && prefix && ICON_FILE.test(file) ? file : null;
  } catch {
    return null;
  }
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const reason = (err: unknown) =>
  err instanceof Error && err.name === "TimeoutError" ? tr("not responding", "ne répond pas") : err instanceof Error ? err.message : String(err);

/**
 * ARC Tracker: `fullRotation` gives, for each UTC hour, each map's minor and major condition ("None" when there is
 * none) for the next 24 hours from the hour in progress (`currentHour`). Also learns names and categories.
 */
function fromArcTracker(raw: unknown, labels: Labels): Slot[] {
  const r = raw as {
    currentHour?: unknown;
    scheduleAvailable?: unknown;
    fullRotation?: unknown;
    eventTypes?: Record<string, { displayName?: unknown; icon?: unknown; category?: unknown; localizations?: Record<string, unknown> }>;
    maps?: Record<string, { displayName?: unknown; localizations?: Record<string, unknown> }>;
  };
  if (r?.scheduleAvailable === false) return [];
  if (!Array.isArray(r?.fullRotation) || typeof r.currentHour !== "number") throw new Error(tr("unexpected answer", "réponse inattendue"));

  const icons: Record<string, string> = {};
  for (const t of Object.values(r.eventTypes ?? {})) {
    const en = str(t?.displayName);
    if (!en || en === "None") continue;
    const icon = str(t.icon, 300);
    if (icon) icons[en] = icon;
    const category = t.category === "major" || t.category === "minor" ? t.category : undefined;
    labels.events[en] = { ...labels.events[en], fr: str(t.localizations?.fr) ?? labels.events[en]?.fr, category: category ?? labels.events[en]?.category, icon };
  }
  for (const [id, m] of Object.entries(r.maps ?? {})) {
    if (!/^[a-z0-9-]{1,40}$/.test(id)) continue;
    labels.maps[id] = {
      en: str(m?.localizations?.en) ?? str(m?.displayName) ?? labels.maps[id]?.en,
      fr: str(m?.localizations?.fr) ?? labels.maps[id]?.fr,
    };
  }

  // The hour in progress, in UTC, as ARC Tracker counts it (our clock may be a little off around the hour).
  const now = Date.now();
  let base = Math.floor(now / HOUR) * HOUR;
  const drift = (((r.currentHour - new Date(base).getUTCHours()) % 24) + 24) % 24;
  if (drift === 1) base += HOUR;
  else if (drift === 23) base -= HOUR;

  const out: Slot[] = [];
  for (const h of r.fullRotation as { hour?: unknown; maps?: Record<string, { minor?: unknown; major?: unknown }> }[]) {
    if (typeof h?.hour !== "number" || h.hour < 0 || h.hour > 23 || !h.maps) continue;
    const start = base + (((h.hour - r.currentHour + 24) % 24) * HOUR);
    for (const [mapId, m] of Object.entries(h.maps)) {
      if (!/^[a-z0-9-]{1,40}$/.test(mapId)) continue;
      for (const kind of ["major", "minor"] as const) {
        const name = str(m?.[kind]);
        if (!name || name === "None") continue;
        out.push({ name, mapId, start, end: start + HOUR, iconUrl: icons[name] ?? null });
      }
    }
  }
  return out;
}

function fromMetaForge(raw: unknown): Slot[] {
  const list = (raw as { data?: unknown })?.data;
  if (!Array.isArray(list)) throw new Error(tr("unexpected answer", "réponse inattendue"));
  const out: Slot[] = [];
  for (const e of list as { name?: unknown; map?: unknown; icon?: unknown; startTime?: unknown; endTime?: unknown }[]) {
    const name = str(e?.name);
    const map = str(e?.map);
    const start = Number(e?.startTime);
    const end = Number(e?.endTime);
    if (!name || !map || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    out.push({ name, mapId: mapIdOf(map), start, end, iconUrl: str(e.icon, 300) ?? null });
  }
  return out;
}

/** Embark: every condition with its hour in each region, minor or major. Learns categories and icons too. */
function fromEmbark(raw: unknown, region: ArcRegion, labels: Labels): Slot[] {
  const list = (raw as { conditions?: unknown })?.conditions;
  if (!Array.isArray(list)) throw new Error(tr("unexpected answer", "réponse inattendue"));
  const out: Slot[] = [];
  for (const c of list as { type?: unknown; conditionName?: unknown; mapDisplayName?: unknown; regions?: Record<string, { start?: unknown; end?: unknown }>; iconUrl?: unknown }[]) {
    const name = str(c?.conditionName);
    const map = str(c?.mapDisplayName);
    const w = c?.regions?.[region];
    if (!name || !map || !w) continue;
    const start = Date.parse(String(w.start));
    const end = Date.parse(String(w.end));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const iconUrl = str(c.iconUrl, 300) ?? null;
    if (c.type === "major" || c.type === "minor") labels.events[name] = { ...labels.events[name], category: c.type };
    out.push({ name, mapId: mapIdOf(map), start, end, iconUrl });
  }
  return out;
}

const sortSlots = (s: Slot[]) => s.sort((a, b) => a.start - b.start || a.mapId.localeCompare(b.mapId) || a.name.localeCompare(b.name));

export default function createArcRaidersModule(): HubModule {
  let ctx: ModuleContext;
  let settings: Required<Settings> = { region: "europe", favorites: [] };
  let cache: Cache | undefined;
  let labels: Labels = structuredClone(BASE_LABELS);
  let error: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let inflight: Promise<void> | undefined;
  let offLang: (() => void) | undefined;
  let game: ReturnType<typeof createGameLink> | undefined;
  /** Served picture name → its URL (only these are served). */
  const icons = new Map<string, string>();

  const file = (name: string) => path.join(ctx.dir, name);

  const eventLabel = (name: string) => (getLang() === "fr" && labels.events[name]?.fr) || name;
  const mapLabel = (id: string) => {
    const m = labels.maps[id];
    return (getLang() === "fr" ? m?.fr : undefined) || m?.en || id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  };

  function state(): ArcState {
    const now = Date.now();
    const mine = cache?.region === settings.region ? cache : undefined;
    const all = mine?.events ?? [];
    const events: ArcEvent[] = all
      .filter((e) => e.end > now && e.start < now + AHEAD_MS)
      .map((e) => {
        const f = iconFile(e.iconUrl ?? labels.events[e.name]?.icon);
        return {
          name: e.name,
          label: eventLabel(e.name),
          mapId: e.mapId,
          map: mapLabel(e.mapId),
          category: labels.events[e.name]?.category ?? null,
          icon: f ? `/m/${ARC_ID}/icon/${f}` : null,
          start: e.start,
          end: e.end,
        };
      });
    const choices = (ids: Iterable<string>, label: (id: string) => string): ArcChoice[] =>
      [...new Set(ids)].map((id) => ({ id, label: label(id) })).sort((a, b) => a.label.localeCompare(b.label));
    return {
      region: settings.region,
      favorites: settings.favorites,
      events,
      maps: choices([...Object.keys(labels.maps), ...all.map((e) => e.mapId)], mapLabel),
      // Conditions in the schedule, and the favorite ones even if they are not in it right now.
      names: choices(
        [...all.map((e) => e.name), ...settings.favorites.filter((f) => f.startsWith("event:")).map((f) => f.slice(6))],
        eventLabel,
      ),
      source: mine?.source ?? null,
      fetchedAt: mine?.fetchedAt ?? null,
      error,
    };
  }

  const push = () => ctx.broadcast("state", state());

  function remember(slots: Slot[]) {
    for (const url of [...slots.map((e) => e.iconUrl), ...Object.values(labels.events).map((e) => e.icon)]) {
      const f = iconFile(url);
      if (f && url) icons.set(f, url);
    }
  }

  /** ARC Tracker's answer, learning its names (French, categories, icons). */
  async function arcTracker(q: string) {
    const learnt = structuredClone(labels);
    const events = fromArcTracker(await getJson(ARCTRACKER + q), learnt);
    labels = { ...learnt, at: Date.now() };
    writeJson(file("labels.json"), labels);
    return events;
  }

  /** Embark, else ARC Tracker, else MetaForge. Throws with every reason when none has a schedule. */
  async function download(region: ArcRegion): Promise<{ source: ArcSource; events: Slot[] }> {
    const q = `?region=${encodeURIComponent(region)}`;
    const failed: string[] = [];
    const empty = tr("no schedule", "pas de planning");
    const sources: [ArcSource, string, () => Promise<Slot[]>][] = [
      ["embark", "Embark", async () => {
        const learnt = structuredClone(labels);
        const events = fromEmbark(await getJson(EMBARK), region, learnt);
        labels = learnt;
        // The French names come from ARC Tracker: once a day, without waiting for it.
        if (events.length && Date.now() - (labels.at ?? 0) > LABELS_MS) void arcTracker(q).then(() => push(), () => {});
        return events;
      }],
      ["arctracker", "ARC Tracker", () => arcTracker(q)],
      ["metaforge", "MetaForge", async () => fromMetaForge(await getJson(METAFORGE + q))],
    ];
    for (const [source, label, get] of sources) {
      try {
        const events = await get();
        // Only what is still ahead counts: an old schedule is no schedule.
        if (events.some((e) => e.end > Date.now() + 6 * HOUR)) return { source, events };
        failed.push(`${label}: ${empty}`);
      } catch (err) {
        failed.push(`${label}: ${reason(err)}`);
      }
      ctx.log.warn(failed.at(-1));
    }
    throw new Error(failed.join(" · "));
  }

  function fetchSchedule(): Promise<void> {
    if (inflight) return inflight;
    const region = settings.region;
    inflight = (async () => {
      try {
        const { source, events } = await download(region);
        if (region !== settings.region) return; // changed meanwhile: that one fetches its own
        cache = { region, source, fetchedAt: Date.now(), events: sortSlots(events) };
        remember(cache.events);
        writeJson(file("schedule.json"), cache);
        error = null;
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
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
      if (last - Date.now() < 6 * HOUR) wait = Math.min(wait, RETRY_MS);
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
    const type = name.endsWith(".svg") ? "image/svg+xml" : name.endsWith(".png") ? "image/png" : name.endsWith(".webp") ? "image/webp" : "image/jpeg";
    const local = file(path.join("icons", name));
    let body: Buffer | undefined;
    try {
      body = fs.readFileSync(local);
    } catch {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
      if (!r?.ok) return false;
      body = Buffer.from(await r.arrayBuffer());
      if (body.length > 2 * 1024 * 1024) return false;
      fs.mkdirSync(path.dirname(local), { recursive: true });
      fs.writeFileSync(local, body);
    }
    // A picture from the internet: never let an SVG run anything if it is opened on its own.
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=604800", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff" });
    res.end(body);
    return true;
  }

  return {
    info: { id: ARC_ID, name: "ARC Raiders", version: "1.2.1" },

    start(context) {
      ctx = context;
      const saved = readJson<Settings>(file("settings.json"));
      if (saved) {
        if (isRegion(saved.region)) settings.region = saved.region;
        if (Array.isArray(saved.favorites)) {
          // 1.0 kept maps by MetaForge's name ("map:Dam"): now by id.
          const favs = saved.favorites
            .filter((f): f is string => typeof f === "string")
            .map((f) => (f.startsWith("map:") && !/^map:[a-z0-9-]+$/.test(f) ? `map:${mapIdOf(f.slice(4))}` : f));
          settings.favorites = [...new Set(favs)].slice(0, 100);
          if (favs.join() !== saved.favorites.join()) saveSettings();
        }
      }
      const l = readJson<Labels>(file("labels.json"));
      if (l?.events && l.maps) labels = { events: { ...labels.events, ...l.events }, maps: { ...labels.maps, ...l.maps } };
      const c = readJson<Cache>(file("schedule.json"));
      // 1.0's cache had no source nor map ids: download again.
      if (c && isRegion(c.region) && Array.isArray(c.events) && c.source && c.events.every((e) => typeof e.mapId === "string")) {
        cache = c;
        remember(c.events);
      }
      const fresh = cache?.region === settings.region && Date.now() - cache.fetchedAt < REFRESH_MS;
      if (fresh) schedule();
      else void fetchSchedule();
      offLang = onLangChange(push);
      game = createGameLink({ log: ctx.log, onChange: (raid) => ctx.broadcast("raid", raid) });
      game.start();
    },

    stop() {
      clearTimeout(timer);
      offLang?.();
      game?.stop();
    },

    async handle(action, payload) {
      const p = (payload ?? {}) as Record<string, unknown>;
      switch (action) {
        case "state":
          return state();
        case "raid":
          return game?.raid;
        case "raid-action": {
          const name = p.action as ArcAction;
          const phase = p.phase;
          if (typeof name !== "string" || !Object.hasOwn(ACTIONS, name) || (phase !== "press" && phase !== "down" && phase !== "up"))
            throw new ModuleError(tr("unknown game action", "action de jeu inconnue"));
          if (!game?.action(name, phase)) throw new ModuleError(tr("The game is not connected", "Le jeu n'est pas connecté"));
          return true;
        }
        case "raid-emote": {
          const i = p.index;
          if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i > 7) throw new ModuleError(tr("unknown emote", "emote inconnue"));
          if (!game?.emote(i)) throw new ModuleError(tr("The game is not connected", "Le jeu n'est pas connecté"));
          return true;
        }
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
          if (typeof key !== "string" || !/^(map:[a-z0-9-]{1,40}|event:.{1,60})$/.test(key))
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
