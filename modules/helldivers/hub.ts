// PC side of DiverLink, the Helldivers 2 Edge: follows the Galactic War and keeps it in modules-data\helldivers.
//
// Sources, in order:
// - Arrowhead's own servers, https://api.live.prod.thehelldiversgame.com/api (what the game reads; not a public API,
//   no key, the language follows Accept-Language: the Major Order and the dispatches come in French).
// - The community mirror of the same answers, https://api.helldivers2.dev/raw/api, when the game's servers fail.
// Planet names come from helldivers-2/json (planets.json, shipped and updated once a day).
//
// While a screen is connected: the war's status every minute, the Major Order and the dispatches every 5 minutes, the
// planets' sizes (WarInfo) once a day. Nobody looking: nothing is asked.
import fs from "node:fs";
import path from "node:path";
import { getLang, onLangChange, tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { compactPlanets, type PlanetTable } from "./names.ts";
import shippedJson from "./planets.json" with { type: "json" };
import { HD_ID, type HdAlert, type HdSettings, type HdState } from "./types.ts";
import { diff, orderPlanets, planetName, readFronts, readNews, readOrder, type Known, type Lang, type RawAssignment, type RawInfo, type RawNews, type RawStatus } from "./war.ts";

/** The planet names shipped (modules/tools/hd2-planets.mjs makes them). */
const shipped = shippedJson as unknown as PlanetTable;

const OFFICIAL = "https://api.live.prod.thehelldiversgame.com/api";
const COMMUNITY = "https://api.helldivers2.dev/raw/api";
const PLANETS = "https://raw.githubusercontent.com/helldivers-2/json/master/planets/planets.json";
const UA = "RaidtechEdge-DiverLink/1.0";

const MINUTE = 60_000;
const STATUS_MS = MINUTE;
const ORDER_MS = 5 * MINUTE;
const DAY_MS = 24 * 60 * MINUTE;
/** After a failure, wait this long before trying again. */
const RETRY_MS = 2 * MINUTE;
/** Dispatches asked from this far back. */
const NEWS_BACK_S = 14 * 24 * 3600;
const MAX_ALERTS = 30;

const DEFAULTS: HdSettings = { order: true, defense: true, results: true, onlyOrder: false };

/** The game's last answers, kept so a restart shows the war at once (and in either language). */
interface Cache {
  source: "arrowhead" | "community";
  fetchedAt: number;
  /** Local ms at war time 0. */
  epoch: number;
  status: RawStatus;
  orders?: RawAssignment[];
  ordersAt?: number;
  news?: RawNews[];
  lang?: Lang;
}

export default function createDiverLinkModule(): HubModule {
  let ctx: ModuleContext;
  let cache: Cache | undefined;
  let info: { warId: number; at: number; data: RawInfo } | undefined;
  let names: PlanetTable = shipped;
  let namesAt = 0;
  let known: Known | undefined;
  let alerts: HdAlert[] = [];
  let settings: HdSettings = { ...DEFAULTS };
  let error: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let busy: Promise<void> | undefined;
  let offLang: (() => void) | undefined;
  /** Stopped (updated, uninstalled): a round still on its way ends there, it tells no one and plans no other. */
  let stopped = true;

  const file = (name: string) => path.join(ctx.dir, name);
  const readJson = <T>(f: string): T | undefined => {
    try {
      return JSON.parse(fs.readFileSync(f, "utf8")) as T;
    } catch {
      return undefined;
    }
  };
  const writeJson = (name: string, value: unknown) => {
    try {
      fs.mkdirSync(ctx.dir, { recursive: true });
      fs.writeFileSync(file(name), JSON.stringify(value));
    } catch (e) {
      ctx.log.warn(`cannot save ${name}: ${(e as Error).message}`);
    }
  };
  const lang = (): Lang => (getLang() === "fr" ? "fr" : "en");

  /** One GET to the game's servers, else the community mirror (the same answer). */
  async function get<T>(route: string, from: "arrowhead" | "community"): Promise<T> {
    const base = from === "arrowhead" ? OFFICIAL : COMMUNITY;
    const headers: Record<string, string> = { "Accept-Language": lang() === "fr" ? "fr-FR" : "en-US", "User-Agent": UA, Accept: "application/json" };
    if (from === "community") headers["X-Super-Client"] = "raidtech-edge-diverlink";
    const r = await fetch(`${base}/${route}`, { headers, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`${route}: HTTP ${r.status}`);
    return (await r.json()) as T;
  }

  /** The source to use: the game's servers, unless they failed the last time and the mirror did not. */
  async function both<T>(route: string): Promise<{ data: T; source: "arrowhead" | "community" }> {
    try {
      return { data: await get<T>(route, "arrowhead"), source: "arrowhead" };
    } catch (e) {
      try {
        return { data: await get<T>(route, "community"), source: "community" };
      } catch {
        throw e;
      }
    }
  }

  async function fetchWar(full: boolean) {
    const now = Date.now();
    // The war's id changes with each new war (rare): read with the planets' sizes, once a day.
    if (!info || now - info.at > DAY_MS) {
      const { data: id } = await both<{ id: number }>("WarSeason/current/WarID");
      const { data } = await both<RawInfo>(`WarSeason/${id.id}/WarInfo`);
      info = { warId: id.id, at: now, data: { planetInfos: data.planetInfos.map((p) => ({ index: p.index, maxHealth: p.maxHealth, sector: p.sector })) } };
      writeJson("warinfo.json", info);
    }
    const warId = info.warId;
    const { data: status, source } = await both<RawStatus>(`WarSeason/${warId}/Status`);
    if (!Array.isArray(status?.planetStatus) || typeof status.time !== "number") throw new Error("Status: unexpected answer");
    const epoch = Date.now() - status.time * 1000;
    const next: Cache = { ...cache, source, fetchedAt: Date.now(), epoch, status } as Cache;
    if (full || !cache?.ordersAt || now - cache.ordersAt > ORDER_MS || cache.lang !== lang()) {
      next.orders = (await both<RawAssignment[]>(`v2/Assignment/War/${warId}`)).data;
      next.ordersAt = Date.now();
      next.news = (await both<RawNews[]>(`NewsFeed/${warId}?fromTimestamp=${Math.max(0, Math.floor(status.time - NEWS_BACK_S))}`)).data;
      next.lang = lang();
    }
    cache = next;
    writeJson("war.json", cache);
    // What changed since the last look (a defense starting, a planet held…).
    const order = cache.orders?.[0];
    const d = diff(known, status, order, names, lang(), Date.now());
    known = d.known;
    writeJson("known.json", known);
    if (d.alerts.length) {
      alerts = [...alerts.filter((a) => !d.alerts.some((n) => n.id === a.id)), ...d.alerts].slice(-MAX_ALERTS);
      writeJson("alerts.json", alerts);
      for (const a of d.alerts) ctx.log.info(`${a.kind}: ${a.title}`);
    }
    error = undefined;
    void updateNames();
  }

  /** Planet names: helldivers-2/json once a day, over the list shipped (a planet added by a game update gets its name). */
  async function updateNames() {
    if (Date.now() - namesAt < DAY_MS) return;
    namesAt = Date.now();
    try {
      const r = await fetch(PLANETS, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) return;
      const table = compactPlanets(await r.json());
      if (Object.keys(table).length < 100) return;
      names = { ...shipped, ...table };
      writeJson("planets.json", { at: namesAt, table });
    } catch {
      /* the list shipped (or the last one) stays */
    }
  }

  function state(): HdState {
    const l = lang();
    const order = cache?.orders?.[0];
    const inOrder = orderPlanets(order);
    const shown = alerts.filter((a) => {
      if (a.kind === "order") return settings.order;
      if (a.kind === "defense" ? !settings.defense : !settings.results) return false;
      return !settings.onlyOrder || (a.planet !== undefined && inOrder.includes(a.planet));
    });
    return {
      source: cache?.source ?? null,
      fetchedAt: cache?.fetchedAt ?? 0,
      error,
      players: cache ? cache.status.planetStatus.reduce((n, p) => n + (p.players || 0), 0) : 0,
      order: cache ? readOrder(order, cache.ordersAt ?? cache.fetchedAt, names, l) : null,
      fronts: cache ? readFronts(cache.status, info?.data, cache.epoch, names, l, inOrder) : [],
      news: cache ? readNews(cache.news, cache.epoch) : [],
      // A planet's name in the Edge's language, whatever it was when the alert came.
      alerts: shown.map((a) => (a.planet !== undefined ? { ...a, title: planetName(names, a.planet, l) } : a)),
      settings,
    };
  }

  const push = () => ctx.broadcast("state", state());

  /** One round: the war (and the order and dispatches when due), then the next round while someone looks. */
  function tick(full = false): Promise<void> {
    if (busy) return busy;
    clearTimeout(timer);
    if (stopped) return Promise.resolve();
    busy = fetchWar(full)
      .catch((e: Error) => {
        error = e.message;
        if (!stopped) ctx.log.warn(e.message);
      })
      .finally(() => {
        busy = undefined;
        if (stopped) return;
        push();
        schedule(error ? RETRY_MS : STATUS_MS);
      });
    return busy;
  }

  function schedule(ms: number) {
    clearTimeout(timer);
    if (!stopped && ctx.clientCount() > 0) timer = setTimeout(() => void tick(), ms);
  }

  return {
    info: { id: HD_ID, name: "DiverLink", version: "1.0.0" },

    start(context) {
      ctx = context;
      stopped = false;
      const saved = readJson<Partial<HdSettings>>(file("settings.json"));
      if (saved) for (const k of Object.keys(DEFAULTS) as (keyof HdSettings)[]) if (typeof saved[k] === "boolean") settings[k] = saved[k]!;
      const c = readJson<Cache>(file("war.json"));
      if (c?.status && Array.isArray(c.status.planetStatus) && typeof c.epoch === "number") cache = c;
      const i = readJson<typeof info>(file("warinfo.json"));
      if (i?.data?.planetInfos && typeof i.warId === "number") info = i;
      const n = readJson<{ at: number; table: PlanetTable }>(file("planets.json"));
      if (n?.table) {
        names = { ...shipped, ...n.table };
        namesAt = n.at;
      }
      known = readJson<Known>(file("known.json"));
      alerts = readJson<HdAlert[]>(file("alerts.json"))?.filter((a) => typeof a?.id === "string") ?? [];
      // A new language: the order and the dispatches in it at the next round.
      offLang = onLangChange(() => {
        push();
        void tick(true);
      });
      if (ctx.clientCount() > 0) void tick();
    },

    stop() {
      stopped = true;
      clearTimeout(timer);
      offLang?.();
    },

    onClientsChanged(count) {
      if (stopped) return;
      if (count <= 0) clearTimeout(timer);
      // Someone looks again: a fresh war if the last one is old, else the next round on time.
      else if (!busy && (!cache || Date.now() - cache.fetchedAt > STATUS_MS)) void tick();
      else if (!busy) schedule(Math.max(1000, STATUS_MS - (Date.now() - (cache?.fetchedAt ?? 0))));
    },

    async handle(action, payload) {
      const p = (payload ?? {}) as Record<string, unknown>;
      switch (action) {
        case "state":
          return state();
        case "refresh":
          await tick(true);
          return state();
        case "settings": {
          for (const k of Object.keys(DEFAULTS) as (keyof HdSettings)[]) if (typeof p[k] === "boolean") settings[k] = p[k] as boolean;
          writeJson("settings.json", settings);
          push();
          return state();
        }
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },
  };
}
