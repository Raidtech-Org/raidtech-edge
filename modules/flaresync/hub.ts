// PC side of FlareSync, the RaiderFlare add-on that shows the user's ArcTracker account.
//
// Keys: modules-data\flaresync\keys.json ({ "appKey": "arc_k1_…", "userKey": "arc_u1_…" }), written by the user in
// Notepad (action open-keys), read again when saved. They never leave the hub: the Edge only gets FlareState.
// Refresh: every 10 minutes, on `state` when the data is older than 2 minutes, on `refresh`, and after a match
// (`match-ended`: the rounds alone at +15 s, +30 s, +1, +2, +3, +5 min until a new one shows, then everything). A full refresh is
// 8 user requests (9 with a second stash page), plus up to 3 pages of older raids until the whole history is read;
// our own budget is 50 per rolling hour, ArcTracker allows 500.
// Public data (items, quests, hideout, projects) is cached in public.json for 24 h, the last good state in
// state.json, the raid history in rounds.json, item pictures in img\ (only from cdn.arctracker.io, served as
// /m/flaresync/img/<itemId>).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { resourcePath } from "../../apps/hub/src/runtime.ts";
import { ApiError, createApi, parseKeys, type Keys } from "./api.ts";
import { itemRef, neededItems, popupsBetween, projectRows, questOpen, raidSummary, researchRows, stashState, upgradeRows, withLocal, withLocalRaids } from "./compute.ts";
import { defaultLocalDb, localStamp, readLocal, type LocalData } from "./local.ts";
import { fromCache, imageUrl, roundsTotalOf, syncedOf, toCache, toPublicData, toRounds, toUserData, type UserRaw } from "./normalize.ts";
import { FLARE_ID, OPTIONAL_SCOPES, SCOPES, type FlareSetup, type FlareState, type PublicData, type QuestRow, type RaidRow, type StationRow, type Text } from "./types.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const REFRESH_MS = 10 * MIN;
const STALE_MS = 2 * MIN;
const ERROR_RETRY_MS = 5 * MIN;
const PUBLIC_MS = 24 * HOUR;
/** Rounds checks after a match: ArcTracker usually has the raid ~15 s after it ends, later when its app is slow. */
const MATCH_RETRIES = [15_000, 30_000, ...[1, 2, 3, 5].map((m) => m * MIN)];
/** Requests per rolling hour we allow ourselves (8 full refreshes' worth). */
const HOURLY_BUDGET = 50;
const FULL_REFRESH = 9;
/** Raids listed with their loot; the history behind them keeps only the figures. */
const MAX_RAIDS = 50;
/** Older raids fetched per refresh until the whole history is here (ArcTracker gives at most 200 a request). */
const HISTORY_PAGE = 200;
const HISTORY_PAGES_PER_REFRESH = 3;
const IMG_MAX = 2 * 1024 * 1024;
const UA = "RaidtechEdge-FlareSync/1.0";

export { SCOPES };

const USER_CALLS: [keyof UserRaw, string, string][] = [
  ["profile", "/api/v2/user/profile", "profile:read"],
  ["stash", "/api/v2/user/stash?page=1&per_page=500", "stash:read"],
  ["loadout", "/api/v2/user/loadout", "loadout:read"],
  ["quests", "/api/v2/user/quests", "quests:read"],
  ["hideout", "/api/v2/user/hideout", "hideout:read"],
  ["projects", "/api/v2/user/projects", "projects:read"],
  ["rounds", `/api/v2/user/rounds?limit=${MAX_RAIDS}`, "rounds:read"],
  ["blueprints", "/api/v2/user/blueprints", "blueprints:read"],
];

const PUBLIC_CALLS = { items: "/api/items", quests: "/api/quests", hideout: "/api/hideout", projects: "/api/projects" } as const;

export interface Timers { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }

export interface FlareOptions {
  fetch?: typeof fetch;
  now?: () => number;
  /** Opens keys.json for the user (Notepad by default). */
  openFile?: (file: string) => void;
  timers?: Timers;
  /** Watch keys.json for changes (default true). */
  watch?: boolean;
  /** ARC Tracker's PC app database (local.ts); null: not used. Default: %APPDATA%\ARC Tracker\arctracker-local.sqlite. */
  localDb?: string | null;
}

/** How often ARC Tracker's PC app database is checked for changes (a cheap stat; read only when it changed). */
const LOCAL_CHECK_MS = 30_000;

const emptyState = (setup: FlareSetup): FlareState => ({
  setup, needed: [], owned: [], quests: [], completedQuests: 0, raids: [], stations: [], popups: [],
});

/** The raid history: newest first, one row per id, loot kept on the newest MAX_RAIDS only. */
export function mergeRounds(history: RaidRow[], fresh: RaidRow[]): RaidRow[] {
  const byId = new Map(history.map((r) => [r.id, r]));
  for (const r of fresh) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => b.at - a.at).map((r, i) => (i < MAX_RAIDS || !r.loot.length ? r : { ...r, loot: [] }));
}

const defaultTimers: Timers = {
  set(fn, ms) {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  },
  clear: (h) => clearTimeout(h as NodeJS.Timeout),
};

const openInNotepad = (file: string) => {
  spawn("notepad.exe", [file], { detached: true, stdio: "ignore" }).unref();
};

const hhmm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * What the Edge may show of an error: our own translated ArcTracker messages, else a generic line. Raw texts
 * (a JS error, ArcTracker's own words on a 401/403) stay in the hub's log.
 */
const shownError = (err: unknown) =>
  err instanceof ApiError && (err.kind === "http" || err.kind === "unreachable" || err.kind === "rate-limited")
    ? err.message
    : tr("unexpected error, see the hub log", "erreur inattendue, voir le journal du hub");

function keysTemplate() {
  return JSON.stringify({
    appKey: "",
    userKey: "",
    _help: tr(
      `appKey: on arctracker.io, Developer apps → "Register app", then copy the app key (arc_k1_…). userKey: Settings → Developer access → "Create an API key" with the scopes ${SCOPES.join(" ")}, then copy it (arc_u1_…). Paste each between the quotes and save: FlareSync reads this file at once.`,
      `appKey : sur arctracker.io, Developer apps → « Register app », puis copie la clé de l'app (arc_k1_…). userKey : Settings → Developer access → « Create an API key » avec les droits ${SCOPES.join(" ")}, puis copie-la (arc_u1_…). Colle chacune entre les guillemets et enregistre : FlareSync relit ce fichier tout de suite.`,
    ),
  }, null, 2) + "\n";
}

function setupText(kind: FlareSetup, scopes: string[] = []): Text | undefined {
  switch (kind) {
    case "app-key-rejected":
      return { en: "ArcTracker refused the app key (appKey, arc_k1_…): check it on the Developer Dashboard.", fr: "ArcTracker a refusé la clé de l'app (appKey, arc_k1_…) : vérifie-la sur le Developer Dashboard." };
    case "user-key-rejected":
      return { en: "ArcTracker refused your personal key (userKey, arc_u1_…): create a new one in Settings → Developer access.", fr: "ArcTracker a refusé ta clé personnelle (userKey, arc_u1_…) : crées-en une dans Settings → Developer access." };
    case "scope-missing":
      return { en: `Your personal key lacks: ${scopes.join(", ")}. Create a key with every scope.`, fr: `Il manque à ta clé personnelle : ${scopes.join(", ")}. Crée une clé avec tous les droits.` };
    default:
      return undefined;
  }
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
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

const newest = (s: FlareState) => s.raids.reduce<FlareState["raids"][number] | undefined>((b, r) => (!b || r.at > b.at ? r : b), undefined);

/** The state the Edge gets, from public and user data. */
function buildState(pub: PublicData, raw: UserRaw, now: number, warn: (m: string) => void, history?: RaidRow[], local?: LocalData): FlareState {
  const read = toUserData(raw, pub, warn);
  const user = withLocal(read.user, local);
  const profile = read.profile && local?.level ? { ...read.profile, level: local.level } : read.profile;
  const live: PublicData = { ...pub, projects: pub.projects.filter((p) => (p.startsAt ?? -Infinity) <= now && now < (p.endsAt ?? Infinity)) };
  const { needed, owned } = neededItems(live, user);

  const quests: QuestRow[] = [];
  for (const q of pub.quests) {
    if (user.questsDone.has(q.id)) continue;
    const progress = user.questProgress.get(q.id);
    // With ARC Tracker's PC app data, only the quests the game has in progress; else open ones and started ones.
    if (!questOpen(pub, user, q) && (user.questsOpen || !progress)) continue;
    const total = q.objectives.length;
    const done = Math.min(progress ?? 0, total);
    const row: QuestRow = {
      id: q.id, name: q.name, trader: q.trader, done, total, xp: q.xp, ready: total > 0 && done >= total,
      steps: q.objectives.map((text, i) => ({ text, done: i < done })),
      rewards: q.rewards.map((r) => ({ ...itemRef(pub, r.itemId), qty: r.qty })),
    };
    if (q.map) row.map = q.map;
    if (q.research) row.research = true;
    quests.push(row);
  }
  quests.sort((a, b) => Number(b.ready) - Number(a.ready) || Number(!!a.research) - Number(!!b.research) || b.done / (b.total || 1) - a.done / (a.total || 1));

  const stations: StationRow[] = pub.hideout.map((s) => ({
    id: s.id, name: s.name, level: user.stations.get(s.id) ?? 0, max: Math.max(...s.levels.map((l) => l.level)),
  }));

  // Every raid known (the cached history plus this answer's), the newest MAX_RAIDS listed with their loot.
  const all = mergeRounds(history ?? [], user.rounds);
  const raids = all.slice(0, MAX_RAIDS);

  // ArcTracker's own stash figures (the game's slots and value), else ours: slots used and their sell value.
  const stash = stashState(pub, user);
  const quick = [...user.stash, ...(user.overflow ?? [])].reduce((n, e) => n + e.qty * (pub.items.get(e.itemId)?.value ?? 0), 0);
  const counters: NonNullable<FlareState["counters"]> = {
    ready: quests.filter((q) => q.ready).length,
    quests: quests.filter((q) => !q.research).length,
    tasks: quests.filter((q) => q.research).length,
    toFind: needed.reduce((n, x) => n + Math.max(0, x.need - x.have), 0),
    toFindItems: needed.length,
    stash: stash.used ?? user.stash.length,
    stashValue: stash.value ?? quick,
  };
  if (stash.max !== undefined) counters.stashMax = stash.max;
  const state: FlareState = {
    setup: "ok", fetchedAt: now, counters,
    needed, owned, quests, completedQuests: user.questsDone.size,
    raids, raidSummary: withLocalRaids(raidSummary(all, user.roundsTotal), local?.raids),
    stations, popups: [],
    research: researchRows(pub, user), projects: projectRows(live, user), stash, upgrades: upgradeRows(pub, user),
  };
  if (profile) state.profile = profile;
  if (user.syncedAt !== undefined) state.syncedAt = user.syncedAt;
  if (local) state.localAt = local.at;
  return state;
}

export default function createFlareSyncModule(opts: FlareOptions = {}): HubModule & { idle(): Promise<void> } {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = opts.now ?? Date.now;
  const timers = opts.timers ?? defaultTimers;
  const openFile = opts.openFile ?? openInNotepad;

  let ctx: ModuleContext;
  let keys: Keys | undefined;
  let keysText: string | undefined | null = null; // null: never read
  let setup: { setup: FlareSetup; detail?: Text } = { setup: "keys-missing" };
  let pub: PublicData | undefined;
  let pubAt = 0;
  let state: FlareState = emptyState("keys-missing");
  /** Every raid read so far (rounds.json), newest first; `cursor`: the offset of the next older page to read. */
  let history: RaidRow[] = [];
  let cursor = 0;
  /** The last state fetched with setup ok in this run: popups compare with it, and only with it. */
  let lastOk: FlareState | undefined;
  /** When we last tried a full refresh (ok or not). */
  let triedAt = 0;
  let inflight: Promise<void> | undefined;
  let timer: unknown;
  let matchTimers: unknown[] = [];
  let matchRound: string | undefined;
  let watcher: fs.FSWatcher | undefined;
  let reloadTimer: unknown;
  let stopped = false;
  /** ARC Tracker's PC app database; the last API answer (to rebuild the state when only that file changed). */
  const localFile = opts.localDb === undefined ? defaultLocalDb() : opts.localDb ?? undefined;
  let localSeen: number | undefined;
  let lastRaw: UserRaw | undefined;
  let localTimer: unknown;
  /** Pictures that failed: not asked again for an hour. */
  const imgFailed = new Map<string, number>();
  let imgWrites = 0;

  const api = createApi({ fetch: doFetch, keys: () => keys, now });
  const file = (name: string) => path.join(ctx.dir, name);
  const push = () => ctx.broadcast("state", state);
  /** Each odd shape is logged once per run, not every 10 minutes. */
  const warned = new Set<string>();
  const warn = (m: string) => {
    if (warned.has(m)) return;
    warned.add(m);
    ctx.log.warn(m);
  };
  /** Rounds checks after a match, still running. */
  const pending = new Set<Promise<void>>();

  /** Reads keys.json again; true when it changed. */
  function reloadKeys(): boolean {
    const text = readText(file("keys.json"));
    if (text === keysText) return false;
    keysText = text;
    const before = keys;
    const p = text === undefined ? { setup: "keys-missing" as const } : parseKeys(text);
    keys = p.keys;
    setup = { setup: p.setup, ...(p.detail ? { detail: p.detail } : {}) };
    if (before?.appKey !== keys?.appKey || before?.userKey !== keys?.userKey) lastOk = undefined;
    if (before && keys && before.userKey !== keys.userKey) {
      // another account: its raid history is not ours
      history = [];
      cursor = 0;
      fs.rmSync(file("rounds.json"), { force: true });
    }
    if (p.setup !== "ok") ctx.log.info(`keys.json: ${p.setup}${p.detail ? ` (${p.detail.en})` : ""}`);
    applySetup(setup.setup, setup.detail);
    return true;
  }

  function applySetup(kind: FlareSetup, detail?: Text, scopes?: string[]) {
    const next: FlareState = { ...state, setup: kind };
    delete next.setupDetail;
    delete next.missingScopes;
    if (detail) next.setupDetail = detail;
    if (scopes?.length) next.missingScopes = scopes;
    state = next;
  }

  /** When the next refresh may run, if not now (rate limited or over our own budget). */
  const blockedUntil = (need = FULL_REFRESH) => api.retryAt() ?? api.budgetFreeAt(HOURLY_BUDGET, need);

  async function ensurePublic() {
    if (pub && now() - pubAt < PUBLIC_MS) return;
    try {
      const [items, quests, hideout, projects] = await Promise.all(Object.values(PUBLIC_CALLS).map((p) => api.getPublic(p)));
      const next = toPublicData({ items, quests, hideout, projects });
      if (!next.items.size) throw new ApiError("http", tr("ArcTracker: no items in its answer", "ArcTracker : aucun objet dans sa réponse"));
      pub = next;
      pubAt = now();
      try {
        writeJson(file("public.json"), toCache(pub, pubAt));
      } catch (err) {
        warn(`public.json not saved: ${errText(err)}`);
      }
    } catch (err) {
      if (!pub) throw err;
      warn(`public data not refreshed, keeping the cached one: ${errText(err)}`);
    }
  }

  async function doRefresh() {
    reloadKeys();
    if (!keys) return;
    const blocked = blockedUntil();
    if (blocked) {
      if (state.retryAt !== blocked) state = { ...state, retryAt: blocked };
      return;
    }
    triedAt = now();
    try {
      await ensurePublic();
    } catch (err) {
      state = { ...state, error: shownError(err) };
      ctx.log.warn("public data:", errText(err));
      return;
    }
    const raw: UserRaw = {};
    const missing: string[] = [];
    for (const [name, url, scope] of USER_CALLS) {
      try {
        const r = await api.getUser(url);
        raw[name] = r?.data ?? null;
        if (name === "stash" && r && morePages(r.meta, r.data)) {
          const r2 = await api.getUser(url.replace("page=1", "page=2"));
          raw.stash = joinPages(r.data, r2?.data);
        }
      } catch (err) {
        if (err instanceof ApiError && err.kind === "scope-missing") {
          // A key made before this scope existed: that page shows less, the rest works.
          if (OPTIONAL_SCOPES.includes(scope)) {
            warn(`${name}: the personal key lacks ${scope}`);
            continue;
          }
          missing.push(...(err.scopes.length ? err.scopes : [scope]));
          raw[name] = null;
          continue;
        }
        if (err instanceof ApiError && (err.kind === "app-key-rejected" || err.kind === "user-key-rejected")) {
          ctx.log.warn(`ArcTracker refused the keys (${err.kind}): ${err.message}`);
          applySetup(err.kind, setupText(err.kind));
          state = { ...state };
          delete state.error;
          return;
        }
        if (err instanceof ApiError && err.kind === "rate-limited") {
          ctx.log.warn(`rate limited until ${hhmm(err.retryAt ?? now())}`);
          state = { ...state, error: tr(`ArcTracker asks to wait until ${hhmm(err.retryAt ?? now())}`, `ArcTracker demande d'attendre ${hhmm(err.retryAt ?? now())}`) };
          if (err.retryAt) state.retryAt = err.retryAt;
          return;
        }
        ctx.log.warn(`${name}: ${errText(err)}`);
        state = { ...state, error: shownError(err) };
        return;
      }
    }
    if (missing.length) {
      const scopes = [...new Set(missing)];
      applySetup("scope-missing", setupText("scope-missing", scopes), scopes);
      delete state.error;
      return;
    }
    history = mergeRounds(history, toRounds(raw.rounds, pub!));
    await backfill(roundsTotalOf(raw.rounds));
    try {
      writeJson(file("rounds.json"), { rounds: history, cursor });
    } catch (err) {
      warn(`rounds.json not saved: ${errText(err)}`);
    }
    lastRaw = raw;
    localSeen = localFile ? localStamp(localFile) : undefined;
    publish(buildState(pub!, raw, now(), warn, history, readLocal(localFile, warn)));
  }

  /** A new state from setup ok: its pop-ups against the last one, kept on disk without them. */
  function publish(next: FlareState) {
    next.popups = popupsBetween(lastOk, next);
    lastOk = next;
    state = next;
    try {
      writeJson(file("state.json"), { ...next, popups: [] });
    } catch (err) {
      warn(`state.json not saved: ${errText(err)}`);
    }
  }

  /**
   * ARC Tracker's PC app data changed (a quest step, a tracked item, a raid): the state is built again from the last
   * API answer, without asking ArcTracker anything.
   */
  function checkLocal() {
    localTimer = undefined;
    if (stopped || !localFile) return;
    try {
      const stamp = localStamp(localFile);
      if (stamp !== localSeen && lastRaw && pub && !inflight && state.setup === "ok") {
        localSeen = stamp;
        const next = buildState(pub, lastRaw, now(), warn, history, readLocal(localFile, warn));
        if (state.fetchedAt !== undefined) next.fetchedAt = state.fetchedAt;
        publish(next);
        push();
      }
    } catch (err) {
      warn(`ARC Tracker's local data: ${errText(err)}`);
    }
    localTimer = timers.set(checkLocal, LOCAL_CHECK_MS);
  }

  /**
   * Reads older raids, a few pages per refresh while our budget keeps room for the next refresh, until the history
   * holds as many as ArcTracker (`total`). The cursor walks the pages from the newest; past the end with raids still
   * missing (a gap after a long time away), it starts over.
   */
  async function backfill(total: number | undefined) {
    if (total === undefined || !pub) return;
    for (let i = 0; i < HISTORY_PAGES_PER_REFRESH && history.length < total; i++) {
      if (api.retryAt() || api.budgetFreeAt(HOURLY_BUDGET, FULL_REFRESH + 1)) return;
      if (cursor >= total) cursor = 0;
      if (cursor === 0) cursor = Math.max(0, MAX_RAIDS - 10); // the newest come with every refresh
      try {
        const r = await api.getUser(`/api/v2/user/rounds?limit=${HISTORY_PAGE}&offset=${cursor}`);
        const page = toRounds(r?.data ?? null, pub);
        if (!page.length) { cursor = total; continue; }
        history = mergeRounds(history, page);
      } catch (err) {
        warn(`older raids: ${errText(err)}`);
        return;
      }
      cursor += HISTORY_PAGE - 10; // a little overlap: new raids push the older ones along
    }
  }

  function refresh(): Promise<void> {
    if (inflight) return inflight;
    const before = state;
    inflight = (async () => {
      try {
        await doRefresh();
      } catch (err) {
        ctx.log.error("refresh failed:", err);
        state = { ...state, error: shownError(err) };
      } finally {
        inflight = undefined;
        if (!stopped) {
          schedule();
          if (state !== before) push(); // nothing new (blocked, keys unchanged): nothing sent
        }
      }
    })();
    return inflight;
  }

  /** Next automatic refresh: a due time, never sooner than the end of a block (429 or our own budget). */
  function schedule() {
    if (timer !== undefined) timers.clear(timer);
    const interval = state.error && !state.retryAt ? ERROR_RETRY_MS : REFRESH_MS;
    const t = now();
    let due = (triedAt || t) + interval;
    const blocked = blockedUntil();
    if (blocked) due = Math.max(due, blocked + 1000);
    timer = timers.set(() => void refresh(), Math.max(1000, due - t));
  }

  function cancelMatch() {
    for (const t of matchTimers) timers.clear(t);
    matchTimers = [];
  }

  /** After a match: only the rounds, until a new one shows; then everything. */
  async function checkRound() {
    if (stopped || !keys || inflight || blockedUntil(1)) return;
    let ids: string[];
    let synced: number | undefined;
    try {
      const r = await api.getUser("/api/v2/user/rounds?limit=1");
      const rounds = toRounds(r?.data ?? null, pub ?? { items: new Map(), quests: [], hideout: [], projects: [] });
      ids = rounds.map((x) => x.id);
      synced = syncedOf({ rounds: r?.data ?? null });
    } catch (err) {
      ctx.log.warn(`after the match: ${errText(err)}`);
      if (err instanceof ApiError && err.kind !== "unreachable" && err.kind !== "http") cancelMatch();
      return;
    }
    if (ids.length && !ids.includes(matchRound ?? "\0")) {
      cancelMatch();
      ctx.log.info(`after the match: new raid ${ids[0]}, full refresh`);
      await refresh();
      return;
    }
    // No new round yet, but ArcTracker may have synced since: the freshness label moves with it.
    if (synced !== undefined && state.setup === "ok" && !inflight && synced > (state.syncedAt ?? -Infinity)) {
      state = { ...state, syncedAt: synced, popups: [] };
      push();
    }
  }

  async function serveImage(id: string, res: ServerResponse): Promise<boolean> {
    const url = imageUrl(pub?.items.get(id)?.image);
    if (!url) return false;
    const ext = /\.(png|webp|jpe?g)$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase();
    if (!ext) return false;
    const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    const local = file(path.join("img", `${id}.${ext}`));
    let body: Buffer | undefined;
    try {
      body = fs.readFileSync(local);
    } catch {
      const failed = imgFailed.get(id);
      if (failed && now() - failed < HOUR) return false;
      try {
        const r = await doFetch(url, { headers: { "User-Agent": UA }, redirect: "error", signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        body = Buffer.from(await r.arrayBuffer());
        if (!body.length || body.length > IMG_MAX) throw new Error(`size ${body.length}`);
        fs.mkdirSync(path.dirname(local), { recursive: true });
        // A temp file then a rename: a stop mid-write never leaves a cut picture that would be served for good, and
        // two requests for the same picture each write their own temp file.
        const tmp = `${local}.${process.pid}.${++imgWrites}.tmp`;
        try {
          fs.writeFileSync(tmp, body);
          fs.renameSync(tmp, local);
        } catch (err) {
          fs.rmSync(tmp, { force: true });
          throw err;
        }
      } catch (err) {
        imgFailed.set(id, now());
        ctx.log.warn(`picture of ${id}: ${errText(err)}`);
        return false;
      }
    }
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=604800", "Content-Security-Policy": "default-src 'none'", "X-Content-Type-Options": "nosniff" });
    res.end(body);
    return true;
  }

  return {
    info: { id: FLARE_ID, name: "FlareSync", version: "1.8.1" },

    start(context) {
      ctx = context;
      stopped = false;
      fs.mkdirSync(ctx.dir, { recursive: true });
      const cached = fromCache(safeJson(readText(file("public.json"))));
      if (cached) {
        pub = cached.pub;
        pubAt = cached.fetchedAt;
      }
      const rounds = safeJson(readText(file("rounds.json")));
      if (rounds && typeof rounds === "object" && Array.isArray((rounds as { rounds?: unknown }).rounds)) {
        history = ((rounds as { rounds: RaidRow[] }).rounds).filter((r) => r && typeof r.id === "string" && typeof r.at === "number" && Array.isArray(r.loot));
        const c = (rounds as { cursor?: unknown }).cursor;
        cursor = typeof c === "number" && c >= 0 ? c : 0;
      }
      const saved = safeJson(readText(file("state.json")));
      if (isSavedState(saved)) state = { ...emptyState("ok"), ...saved, popups: [] };
      delete state.retryAt;
      delete state.error;
      reloadKeys();
      if (opts.watch !== false) {
        try {
          watcher = fs.watch(ctx.dir, (_e, name) => {
            if (name !== "keys.json") return;
            if (reloadTimer !== undefined) timers.clear(reloadTimer);
            reloadTimer = timers.set(() => {
              if (reloadKeys()) {
                ctx.log.info("keys.json changed");
                push();
                void refresh();
              }
            }, 300);
          });
        } catch (err) {
          warn(`keys.json not watched: ${errText(err)}`);
        }
      }
      if (keys && (!state.fetchedAt || now() - state.fetchedAt > STALE_MS)) void refresh();
      else schedule();
      if (localFile) localTimer = timers.set(checkLocal, LOCAL_CHECK_MS);
    },

    stop() {
      stopped = true;
      watcher?.close();
      if (timer !== undefined) timers.clear(timer);
      if (localTimer !== undefined) timers.clear(localTimer);
      if (reloadTimer !== undefined) timers.clear(reloadTimer);
      cancelMatch();
    },

    async idle() {
      while (inflight || pending.size) await Promise.all([inflight, ...pending]);
    },

    async handle(action) {
      switch (action) {
        case "state": {
          if (reloadKeys()) push();
          if (keys && !inflight && !blockedUntil() && (!state.fetchedAt || now() - state.fetchedAt > STALE_MS) && now() - triedAt > STALE_MS)
            void refresh();
          return state;
        }
        case "refresh": {
          reloadKeys();
          if (!keys) return state;
          const blocked = blockedUntil();
          if (blocked) {
            if (state.retryAt !== blocked) {
              state = { ...state, retryAt: blocked };
              push();
            }
            const at = hhmm(blocked);
            throw new ModuleError(tr(`Next refresh possible at ${at}`, `Prochaine actualisation possible à ${at}`));
          }
          await refresh();
          return state;
        }
        case "match-ended": {
          cancelMatch();
          matchRound = newest(state)?.id;
          ctx.log.info(keys ? "match ended: checking ArcTracker for the new raid" : "match ended (no keys: nothing to check)");
          const last = MATCH_RETRIES[MATCH_RETRIES.length - 1];
          for (const ms of MATCH_RETRIES)
            matchTimers.push(timers.set(() => {
              const p: Promise<void> = checkRound()
                .then(() => {
                  // Still waiting after the last check (a new raid cancels the timers): the 10-minute refresh takes over.
                  if (ms === last && matchTimers.length) {
                    matchTimers = [];
                    ctx.log.info("after the match: no new raid on ArcTracker yet, back to the 10-minute refresh");
                  }
                })
                .finally(() => pending.delete(p));
              pending.add(p);
            }, ms));
          return null;
        }
        case "open-keys": {
          const f = file("keys.json");
          if (!fs.existsSync(f)) {
            fs.writeFileSync(f, keysTemplate(), "utf8");
            ctx.log.info(`created ${f}`);
          }
          openFile(f);
          return null;
        }
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },

    async http(subPath: string, req: IncomingMessage, res: ServerResponse) {
      if (req.method !== "GET") return false;
      // The traders' portraits shipped with the add-on (art/, made by modules/tools/game-art.ps1).
      const art = /^\/(art\/trader\/[a-z]{1,30}\.png)$/.exec(subPath);
      if (art) {
        let body: Buffer;
        try {
          body = fs.readFileSync(resourcePath(art[1]!));
        } catch {
          return false;
        }
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400", "X-Content-Type-Options": "nosniff" });
        res.end(body);
        return true;
      }
      const m = /^\/img\/([A-Za-z0-9_-]{1,100})$/.exec(subPath);
      if (!m) return false;
      return serveImage(m[1]!, res);
    },
  };
}

function safeJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isSavedState(v: unknown): v is FlareState {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return ["needed", "owned", "quests", "raids", "stations"].every((k) => Array.isArray(s[k])) && typeof s.fetchedAt === "number";
}

/** The stash's `meta` or `data.pagination` says there is a second page (several spellings tried), or the first one is full. */
function morePages(meta: unknown, data: unknown): boolean {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
  const m = obj(meta) ?? {};
  const p = obj(m.pagination) ?? obj(obj(data)?.pagination) ?? m;
  const pages = Number(p.totalPages ?? p.total_pages ?? p.pages ?? p.lastPage ?? p.last_page);
  if (Number.isFinite(pages)) return pages > 1;
  if (p.hasMore === true || p.has_more === true || p.hasNextPage === true) return true;
  const list = data && typeof data === "object" ? (Array.isArray(data) ? data : (data as Record<string, unknown>).items) : undefined;
  return Array.isArray(list) && list.length >= 500;
}

/** Two stash pages as one. */
function joinPages(a: unknown, b: unknown): unknown {
  const listOf = (v: unknown) => (Array.isArray(v) ? v : v && typeof v === "object" && Array.isArray((v as Record<string, unknown>).items) ? ((v as Record<string, unknown>).items as unknown[]) : []);
  const items = [...listOf(a), ...listOf(b)];
  return Array.isArray(a) ? items : { ...(a as object), items };
}
