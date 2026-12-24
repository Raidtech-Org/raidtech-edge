// PC side of EdgeFin, the Jellyfin Edge: signs in to the user's own server with Quick Connect, follows the Jellyfin apps
// that can be driven (their sessions), drives them, reads the library, and plays on the Xeneon itself (here.ts).
//
// Kept in modules-data\jellyfin: account.json (the server, the access token Jellyfin gave this PC) and settings.json.
// The token never goes to the Edge nor in an address. The Edge sends ids and named commands only: the hub checks them
// and builds the requests, always to the server the user chose.
//
// While a screen is connected: the sessions every 1.5 s when something plays, every 5 s otherwise. Nobody looking:
// nothing is asked.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { getLang, onLangChange, tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { resourcePath } from "../../apps/hub/src/runtime.ts";
import { ApiError, candidates, createApi, discover, probe, type Api, type Fetch } from "./api.ts";
import { createHere, readCan } from "./here.ts";
import { positionAt, readImg, steady, ticks, toChapters, toDetail, toItem, toPlayers, toSegments, type Extras, type Lang, type RawItem, type RawSegment, type RawSession } from "./map.ts";
import { HERE, JF_ID, type JfDetail, type JfHome, type JfLibrary, type JfNow, type JfPage, type JfPlayer, type JfPlayMode, type JfServer, type JfSettings, type JfSort, type JfState } from "./types.ts";

const PLAYING_MS = 1500;
const IDLE_MS = 5000;
const RETRY_MS = 10_000;
/** A new report may be this much older than now: our round, the network, the server. */
const LATE_MS = PLAYING_MS + 2000;
/** What we just asked for is shown this long, whatever the server still says. */
const EXPECT_MS = 2500;
const QUICK_POLL_MS = 3000;
/** Jellyfin forgets a Quick Connect code after 10 minutes. */
const QUICK_LIFE_MS = 9.5 * 60_000;
const PAGE = 48;
const MAX_EXTRAS = 20;
const ID = /^[0-9a-f]{32}$|^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DEFAULTS: JfSettings = { island: true, skip: true };

interface Account {
  deviceId: string;
  server?: JfServer;
  token?: string;
  userId?: string;
  user?: string;
}
type Expected = Partial<Pick<JfNow, "paused" | "position" | "at" | "volume" | "muted" | "audioIndex" | "subIndex">> & { until: number };

/** General commands without a value the Edge may send (the add-ons' remote pads use them). */
const PLAIN = new Set(["MoveUp", "MoveDown", "MoveLeft", "MoveRight", "Select", "Back", "GoHome", "GoToSettings", "GoToSearch", "ToggleContextMenu", "ToggleFullscreen", "TakeScreenshot"]);
const SORTS: Record<JfSort, { sortBy: string; sortOrder: string }> = {
  name: { sortBy: "SortName", sortOrder: "Ascending" },
  added: { sortBy: "DateCreated,SortName", sortOrder: "Descending" },
  year: { sortBy: "ProductionYear,SortName", sortOrder: "Descending" },
  rating: { sortBy: "CommunityRating,SortName", sortOrder: "Descending" },
};
/** What a library shows: its films, its series… rather than its folders. */
const LIBRARY_TYPES: Record<string, string> = { movies: "Movie", tvshows: "Series", music: "MusicAlbum", boxsets: "BoxSet", musicvideos: "MusicVideo" };
const LATEST = new Set(["movies", "tvshows", "music", "homevideos", "musicvideos", ""]);
const PLAY: Record<JfPlayMode, string> = { resume: "PlayNow", start: "PlayNow", next: "PlayNext", last: "PlayLast", shuffle: "PlayShuffle" };

export interface Deps {
  fetch: Fetch;
  discover(): Promise<JfServer[]>;
  now(): number;
}

const invalid = () => new ModuleError(tr("Invalid request", "Requête invalide"));
const num = (v: unknown, min: number, max: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw invalid();
  return Math.max(min, Math.min(max, v));
};
const id = (v: unknown): string => {
  if (typeof v !== "string" || !ID.test(v)) throw invalid();
  return v;
};
/** Quick Connect's routes and the ones used here exist since 10.9. */
const tooOld = (version = "") => {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major < 10 || (major === 10 && minor < 9);
};

export function createJellyfin(overrides: Partial<Deps> = {}): HubModule {
  const deps: Deps = { fetch: (...a) => fetch(...a), discover, now: Date.now, ...overrides };
  let ctx: ModuleContext;
  let account: Account = { deviceId: "" };
  let settings: JfSettings = { ...DEFAULTS };
  /** The player picked last (its deviceId), kept while it is away. */
  let picked: string | undefined;
  let found: JfServer[] = [];
  let players: JfPlayer[] = [];
  let error: string | undefined;
  let quick: { code: string; secret: string; until: number } | undefined;
  let quickTimer: NodeJS.Timeout | undefined;
  let timer: NodeJS.Timeout | undefined;
  let polling: Promise<void> | undefined;
  let sent = "";
  let stopped = true;
  let offLang: (() => void) | undefined;
  const extras = new Map<string, Extras>();
  const reported = new Map<string, number>();
  const expected = new Map<string, Expected>();

  const lang = (): Lang => (getLang() === "fr" ? "fr" : "en");
  const read = <T>(name: string): T | undefined => {
    try {
      return JSON.parse(fs.readFileSync(path.join(ctx.dir, name), "utf8")) as T;
    } catch {
      return undefined;
    }
  };
  const write = (name: string, value: unknown) => {
    try {
      fs.mkdirSync(ctx.dir, { recursive: true });
      const f = path.join(ctx.dir, name);
      fs.writeFileSync(`${f}.tmp`, JSON.stringify(value));
      fs.renameSync(`${f}.tmp`, f);
    } catch (e) {
      ctx.log.warn(`cannot save ${name}: ${(e as Error).message}`);
    }
  };
  const saveAccount = () => write("account.json", account);
  const saveSettings = () => write("settings.json", { ...settings, target: picked });

  const api = (): Api => {
    if (!account.server) throw new ModuleError(tr("No Jellyfin server chosen", "Aucun serveur Jellyfin choisi"));
    return createApi({ url: account.server.url, deviceId: account.deviceId, token: account.token, fetch: deps.fetch });
  };
  const signedIn = (): { api: Api; userId: string } => {
    if (!account.token || !account.userId) throw new ModuleError(tr("Sign in to Jellyfin first", "Connecte-toi d'abord à Jellyfin"));
    return { api: api(), userId: account.userId };
  };

  /** An error of ours, in words. */
  function say(e: unknown): string {
    if (e instanceof ModuleError) return e.message;
    if (e instanceof ApiError) {
      if (e.kind === "offline") return tr("The Jellyfin server does not answer", "Le serveur Jellyfin ne répond pas");
      if (e.kind === "unauthorized") return tr("Jellyfin signed this PC out", "Jellyfin a déconnecté ce PC");
      if (e.status === 403) return tr("Your Jellyfin account may not do that", "Ton compte Jellyfin n'y a pas droit");
      if (e.status === 404) return tr("Jellyfin no longer has it", "Jellyfin ne l'a plus");
      return tr(`Jellyfin refused (${e.status ?? "?"})`, `Jellyfin a refusé (${e.status ?? "?"})`);
    }
    return String((e as Error)?.message ?? e);
  }

  const target = (): JfPlayer | undefined => (picked === HERE ? undefined : (players.find((p) => p.deviceId === picked) ?? players[0]));

  const here = createHere({
    signedIn,
    deviceId: () => account.deviceId,
    lang,
    now: deps.now,
    warn: (text) => ctx.log.warn(text),
    push: () => push(),
    extras: (itemId) => extras.get(itemId),
    loadExtras: (itemId) => loadExtras(itemId),
    nextOf: (seriesId) => {
      const { api: a, userId } = signedIn();
      return nextOf(a, userId, seriesId);
    },
  });

  const state = (): JfState => ({
    setup: !account.server ? "server" : !account.token ? "link" : "ok",
    server: account.server,
    user: account.token ? account.user : undefined,
    quick: quick ? { code: quick.code } : undefined,
    found,
    error,
    players,
    here: here.state(),
    // No app to drive: the Xeneon.
    target: target()?.deviceId ?? HERE,
    settings,
  });
  function push() {
    const s = state();
    const text = JSON.stringify(s);
    if (text === sent) return;
    sent = text;
    ctx.broadcast("state", s);
  }

  /** Jellyfin refused the token: back to Quick Connect, the server kept. */
  function dropToken(why: string) {
    account = { deviceId: account.deviceId, server: account.server };
    saveAccount();
    here.drop();
    players = [];
    clearTimeout(timer);
    error = why;
    push();
  }
  /** Runs a request for the Edge; a refused token ends the link. */
  async function guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      const text = say(e);
      if (e instanceof ApiError) {
        ctx.log.warn(e.message);
        if (e.kind === "unauthorized" && account.token) dropToken(text);
      }
      throw new ModuleError(text);
    }
  }

  // ---- What plays ----

  /** Chapters, tracks and parts to skip of an item being played: asked once, shown when they come. */
  function loadExtras(itemId: string) {
    if (extras.has(itemId)) return;
    extras.set(itemId, { chapters: [], segments: [] });
    for (const k of extras.keys()) {
      if (extras.size <= MAX_EXTRAS) break;
      extras.delete(k);
    }
    const { api: a, userId } = signedIn();
    void Promise.allSettled([
      a.get<RawItem>(`/Items/${itemId}`, { userId }),
      // 10.10 and later, and only with a plugin that finds them: nothing otherwise.
      a.get<{ Items?: RawSegment[] }>(`/MediaSegments/${itemId}`),
    ]).then(([item, seg]) => {
      // The server did not answer: asked again at the next round.
      if (item.status === "rejected") return void extras.delete(itemId);
      extras.set(itemId, {
        streams: item.value?.MediaStreams,
        chapters: toChapters(item.value?.Chapters),
        segments: seg.status === "fulfilled" ? toSegments(seg.value?.Items) : [],
      });
      if (!stopped) void poll();
    });
  }

  function settle(next: JfPlayer[]): JfPlayer[] {
    const now = deps.now();
    return next.map((p) => {
      const exp = expected.get(p.deviceId);
      if (exp && (exp.until <= now || !p.now)) expected.delete(p.deviceId);
      if (!p.now) {
        reported.delete(p.deviceId);
        return p;
      }
      const raw = p.now.position;
      let n = steady(players.find((x) => x.deviceId === p.deviceId)?.now, p.now, reported.get(p.deviceId), LATE_MS);
      reported.set(p.deviceId, raw);
      if (exp && exp.until > now) {
        const { until: _until, ...patch } = exp;
        n = { ...n, ...patch };
      }
      return { ...p, now: n };
    });
  }

  async function round() {
    const { api: a, userId } = signedIn();
    const raw = await a.get<RawSession[]>("/Sessions", { controllableByUserId: userId });
    if (!Array.isArray(raw)) throw new ApiError("refused", "/Sessions: unexpected answer");
    if (!account.token) return; // signed out meanwhile
    for (const s of raw) if (s.NowPlayingItem?.Id && s.SupportsRemoteControl) loadExtras(s.NowPlayingItem.Id);
    players = settle(toPlayers(raw, (i) => extras.get(i), account.deviceId, deps.now(), lang()));
    error = undefined;
  }

  function poll(): Promise<void> {
    if (polling) return polling;
    clearTimeout(timer);
    if (stopped || !account.token) return Promise.resolve();
    let wait = RETRY_MS;
    polling = round()
      .then(() => {
        wait = players.some((p) => p.now) ? PLAYING_MS : IDLE_MS;
      })
      .catch((e: unknown) => {
        const text = say(e);
        if (e instanceof ApiError && e.kind === "unauthorized") return dropToken(text);
        // Said once, not every ten seconds.
        if (error !== text) ctx.log.warn((e as Error).message);
        error = text;
        players = [];
      })
      .finally(() => {
        polling = undefined;
        push();
        schedule(wait);
      });
    return polling;
  }
  function schedule(wait: number) {
    clearTimeout(timer);
    if (stopped || !account.token || ctx.clientCount() <= 0) return;
    timer = setTimeout(() => void poll(), wait);
    timer.unref?.();
  }

  // ---- Driving a player ----

  function playerOf(deviceId: unknown): JfPlayer {
    const p = deviceId === undefined ? target() : players.find((x) => x.deviceId === deviceId);
    if (!p) throw new ModuleError(tr("This player is no longer there", "Ce lecteur n'est plus là"));
    return p;
  }

  async function command(p: Record<string, unknown>) {
    const { api: a } = signedIn();
    const player = playerOf(p.player);
    const n = player.now;
    const session = `/Sessions/${encodeURIComponent(player.id)}`;
    const expect = (patch: Omit<Expected, "until">) => {
      expected.set(player.deviceId, { ...expected.get(player.deviceId), ...patch, until: deps.now() + EXPECT_MS });
      players = players.map((x) => (x.deviceId === player.deviceId && x.now ? { ...x, now: { ...x.now, ...patch } } : x));
      push();
    };
    const playstate = (c: string, q?: { seekPositionTicks: number }) => a.send("POST", `${session}/Playing/${c}`, q);
    const general = (Name: string, args?: Record<string, string>) => a.send("POST", `${session}/Command`, undefined, { Name, Arguments: args ?? {} });
    const seek = async (to: number) => {
      const position = Math.max(0, n?.duration ? Math.min(to, n.duration - 1000) : to);
      await playstate("Seek", { seekPositionTicks: ticks(position) });
      expect({ position, at: deps.now() });
    };
    const name = p.name;
    if (typeof name !== "string") throw invalid();
    if (PLAIN.has(name)) return general(name);
    if (!n) throw new ModuleError(tr("Nothing is playing there", "Rien n'est en lecture dessus"));
    switch (name) {
      case "playpause": {
        // Named, not toggled: a double tap or a late screen cannot do the opposite.
        const pause = typeof p.value === "boolean" ? p.value : !n.paused;
        await playstate(pause ? "Pause" : "Unpause");
        return expect({ paused: pause, position: positionAt(n, deps.now()), at: deps.now() });
      }
      case "stop":
        return playstate("Stop");
      case "next":
        return playstate("NextTrack");
      case "previous":
        return playstate("PreviousTrack");
      case "seek":
        return seek(num(p.value, 0, Number.MAX_SAFE_INTEGER / 10_000));
      case "skip":
        return seek(positionAt(n, deps.now()) + num(p.value, -600_000, 600_000));
      case "volume": {
        const volume = Math.round(num(p.value, 0, 100));
        await general("SetVolume", { Volume: String(volume) });
        return expect({ volume });
      }
      case "mute": {
        // "ToggleMute" is announced by MPV Shim but does nothing there: say which.
        const muted = typeof p.value === "boolean" ? p.value : !n.muted;
        await general(muted ? "Mute" : "Unmute");
        return expect({ muted });
      }
      case "audio": {
        const track = n.audio.find((t) => t.index === p.value);
        if (!track) throw invalid();
        await general("SetAudioStreamIndex", { Index: String(track.index) });
        return expect({ audioIndex: track.index });
      }
      case "subtitles": {
        const index = p.value === -1 ? -1 : n.subs.find((t) => t.index === p.value)?.index;
        if (index === undefined) throw invalid();
        await general("SetSubtitleStreamIndex", { Index: String(index) });
        return expect({ subIndex: index });
      }
      default:
        throw new ModuleError(tr(`unknown command "${name}"`, `commande inconnue « ${name} »`));
    }
  }

  // ---- The library ----

  const cards = (raw: RawItem[] | undefined) => (raw ?? []).filter((i) => i.Id).map((i) => toItem(i, lang()));

  async function libraries(): Promise<JfLibrary[]> {
    const { api: a, userId } = signedIn();
    const r = await a.get<{ Items?: RawItem[] }>("/UserViews", { userId });
    return (r.Items ?? [])
      .filter((v) => v.Id && v.CollectionType !== "livetv" && v.CollectionType !== "books")
      .map((v) => ({ id: v.Id!, name: v.Name || "?", type: v.CollectionType ?? "" }));
  }

  async function home(): Promise<JfHome> {
    const { api: a, userId } = signedIn();
    const [libs, resume, next] = await Promise.all([
      libraries(),
      a.get<{ Items?: RawItem[] }>("/UserItems/Resume", { userId, limit: 16, mediaTypes: "Video", enableTotalRecordCount: false }),
      a.get<{ Items?: RawItem[] }>("/Shows/NextUp", { userId, limit: 16, enableResumable: false, enableTotalRecordCount: false }),
    ]);
    // One library that fails (a disk away) does not empty the page.
    const latest = await Promise.all(
      libs
        .filter((l) => LATEST.has(l.type))
        .slice(0, 6)
        .map(async (library) => ({ library, items: cards(await a.get<RawItem[]>("/Items/Latest", { userId, parentId: library.id, limit: 20 }).catch(() => [])) })),
    );
    return { resume: cards(resume.Items), nextUp: cards(next.Items), latest: latest.filter((l) => l.items.length), libraries: libs };
  }

  async function browse(p: Record<string, unknown>): Promise<JfPage> {
    const { api: a, userId } = signedIn();
    const start = Math.round(num(p.start ?? 0, 0, 1_000_000));
    const search = typeof p.search === "string" ? p.search.trim().slice(0, 100) : "";
    let query;
    if (search) query = { searchTerm: search, recursive: true, includeItemTypes: "Movie,Series,Episode,MusicAlbum,Audio,Video,BoxSet" };
    else {
      const type = typeof p.type === "string" ? p.type : "";
      const types = Object.hasOwn(LIBRARY_TYPES, type) ? LIBRARY_TYPES[type] : undefined;
      const sort = typeof p.sort === "string" && Object.hasOwn(SORTS, p.sort) ? SORTS[p.sort as JfSort] : SORTS.name;
      query = { parentId: id(p.library), recursive: types ? true : undefined, includeItemTypes: types, ...sort, filters: p.unplayed === true ? "IsUnplayed" : undefined };
    }
    const r = await a.get<{ Items?: RawItem[]; TotalRecordCount?: number }>("/Items", { userId, startIndex: start, limit: PAGE, ...query });
    const items = cards(r.Items);
    return { items, total: r.TotalRecordCount ?? items.length, start };
  }

  const nextOf = async (a: Api, userId: string, seriesId: string): Promise<RawItem | undefined> => {
    const r = await a.get<{ Items?: RawItem[] }>("/Shows/NextUp", { userId, seriesId, limit: 1 }).catch(() => undefined);
    if (r?.Items?.[0]) return r.Items[0];
    // All watched, or nothing yet: from its first episode (specials last).
    const all = await a.get<{ Items?: RawItem[] }>(`/Shows/${seriesId}/Episodes`, { userId, limit: 100, enableImages: false });
    return all.Items?.find((e) => e.ParentIndexNumber !== 0) ?? all.Items?.[0];
  };

  async function detail(p: Record<string, unknown>): Promise<JfDetail> {
    const { api: a, userId } = signedIn();
    const raw = await a.get<RawItem>(`/Items/${id(p.id)}`, { userId });
    const d = toDetail(raw, lang());
    const childrenOf = async (parentId: string, sortBy?: string) => cards((await a.get<{ Items?: RawItem[] }>("/Items", { userId, parentId, limit: 200, sortBy })).Items);
    // A season opens its series on that season.
    if (d.kind === "season" && raw.SeriesId) return detail({ id: raw.SeriesId, season: raw.Id });
    if (d.kind === "series") {
      const [seasons, next] = await Promise.all([a.get<{ Items?: RawItem[] }>(`/Shows/${d.id}/Seasons`, { userId }), nextOf(a, userId, d.id)]);
      d.seasons = cards(seasons.Items);
      d.next = next && toItem(next, lang());
      const wanted = typeof p.season === "string" ? p.season : (next as { SeasonId?: string } | undefined)?.SeasonId;
      d.season = (d.seasons.find((s) => s.id === wanted) ?? d.seasons[0])?.id;
      if (d.season) d.children = cards((await a.get<{ Items?: RawItem[] }>(`/Shows/${d.id}/Episodes`, { userId, seasonId: d.season })).Items);
    } else if (d.kind === "album") d.children = await childrenOf(d.id, "ParentIndexNumber,IndexNumber,SortName");
    else if (d.kind === "folder" || d.kind === "artist") d.children = await childrenOf(d.id);
    return d;
  }

  async function play(p: Record<string, unknown>) {
    const { api: a, userId } = signedIn();
    const mode = p.mode as JfPlayMode;
    if (typeof mode !== "string" || !Object.hasOwn(PLAY, mode)) throw invalid();
    const onScreen = p.player === HERE || (p.player === undefined && !target());
    const player = onScreen ? undefined : playerOf(p.player);
    let item = await a.get<RawItem>(`/Items/${id(p.id)}`, { userId });
    if (!player) {
      if (typeof p.client !== "string" || !/^[\w-]{8,64}$/.test(p.client)) throw invalid();
      await here.play(item, mode, p.client, readCan(p.can));
      return { player: tr("the Xeneon", "le Xeneon") };
    }
    if (item.Type === "Series" && mode !== "shuffle") {
      const next = await nextOf(a, userId, item.Id!);
      if (!next?.Id) throw new ModuleError(tr("This series has no episode", "Cette série n'a pas d'épisode"));
      item = next;
    }
    const at = mode === "resume" ? (item.UserData?.PlaybackPositionTicks ?? 0) : 0;
    await a.send("POST", `/Sessions/${encodeURIComponent(player.id)}/Playing`, { playCommand: PLAY[mode], itemIds: item.Id, startPositionTicks: at || undefined });
    if (picked !== player.deviceId) {
      picked = player.deviceId;
      saveSettings();
    }
    return { player: player.device };
  }

  // ---- The server and the account ----

  async function setServer(typed: unknown) {
    if (typeof typed !== "string") throw invalid();
    const urls = candidates(typed.slice(0, 300));
    if (!urls.length) throw new ModuleError(tr("This is not an address", "Ce n'est pas une adresse"));
    let server: JfServer | undefined;
    for (const url of urls) {
      try {
        server = await probe(url, deps.fetch);
        break;
      } catch {
        // the next one
      }
    }
    if (!server) throw new ModuleError(tr("No Jellyfin server answers at this address", "Aucun serveur Jellyfin ne répond à cette adresse"));
    if (tooOld(server.version)) throw new ModuleError(tr(`This server runs Jellyfin ${server.version}: 10.9 or newer is needed`, `Ce serveur est en Jellyfin ${server.version} : il faut la 10.9 ou plus récente`));
    endQuick();
    account = { deviceId: account.deviceId, server };
    saveAccount();
    players = [];
    error = undefined;
    here.drop();
    push();
    await startQuick();
  }

  function endQuick() {
    clearTimeout(quickTimer);
    quick = undefined;
  }
  async function startQuick() {
    if (!account.server || account.token) return;
    if (quick && quick.until > deps.now()) return;
    endQuick();
    try {
      const r = await api().send<{ Code?: string; Secret?: string }>("POST", "/QuickConnect/Initiate");
      if (!r?.Code || !r.Secret) throw new ApiError("refused", "/QuickConnect/Initiate: unexpected answer");
      quick = { code: r.Code, secret: r.Secret, until: deps.now() + QUICK_LIFE_MS };
      error = undefined;
      waitQuick();
    } catch (e) {
      ctx.log.warn(`Quick Connect: ${(e as Error).message}`);
      error =
        e instanceof ApiError && e.kind === "unauthorized"
          ? tr("Quick Connect is off on this server: turn it on in Jellyfin's Dashboard → General", "Quick Connect est désactivé sur ce serveur : active-le dans le Tableau de bord de Jellyfin → Général")
          : say(e);
    }
    push();
  }
  function waitQuick() {
    clearTimeout(quickTimer);
    quickTimer = setTimeout(() => void checkQuick(), QUICK_POLL_MS);
    quickTimer.unref?.();
  }
  async function checkQuick() {
    const q = quick;
    if (!q || stopped) return;
    if (q.until <= deps.now()) {
      endQuick();
      return push();
    }
    try {
      const r = await api().get<{ Authenticated?: boolean }>("/QuickConnect/Connect", { secret: q.secret });
      if (quick !== q) return;
      if (r?.Authenticated) {
        const auth = await api().send<{ AccessToken?: string; User?: { Id?: string; Name?: string } }>("POST", "/Users/AuthenticateWithQuickConnect", undefined, { Secret: q.secret });
        if (quick !== q) return;
        if (!auth?.AccessToken || !auth.User?.Id) throw new ApiError("refused", "sign-in: unexpected answer");
        endQuick();
        account = { ...account, token: auth.AccessToken, userId: auth.User.Id, user: auth.User.Name };
        saveAccount();
        error = undefined;
        ctx.log.info("signed in with Quick Connect");
        push();
        return void poll();
      }
    } catch (e) {
      if (quick !== q) return;
      // The server forgot the code (restarted): the Edge offers a new one. A network failure waits for the next look.
      if (!(e instanceof ApiError && e.kind === "offline")) {
        ctx.log.warn(`Quick Connect: ${(e as Error).message}`);
        endQuick();
        return push();
      }
    }
    waitQuick();
  }

  async function signOut(forgetServer: boolean) {
    await here.stop();
    // Jellyfin forgets the token too; away, it stays in the server's device list until removed there.
    if (account.token) await api().send("POST", "/Sessions/Logout").catch((e: Error) => ctx.log.warn(`sign-out: ${e.message}`));
    endQuick();
    clearTimeout(timer);
    account = { deviceId: account.deviceId, server: forgetServer ? undefined : account.server };
    saveAccount();
    players = [];
    extras.clear();
    error = undefined;
    push();
  }

  return {
    info: { id: JF_ID, name: "EdgeFin", version: "1.0.0" },

    start(context) {
      ctx = context;
      stopped = false;
      const a = read<Account>("account.json");
      account = a && typeof a.deviceId === "string" && a.deviceId ? a : { deviceId: `raidtech-edge-${randomBytes(8).toString("hex")}` };
      if (!a?.deviceId) saveAccount();
      const s = read<Partial<JfSettings> & { target?: string }>("settings.json");
      for (const k of Object.keys(DEFAULTS) as (keyof JfSettings)[]) if (typeof s?.[k] === "boolean") settings[k] = s[k]!;
      if (typeof s?.target === "string") picked = s.target;
      offLang = onLangChange(() => void poll());
      if (ctx.clientCount() > 0) void poll();
    },

    stop() {
      stopped = true;
      clearTimeout(timer);
      endQuick();
      offLang?.();
      void here.stop();
    },

    onClientsChanged(count) {
      if (count <= 0) clearTimeout(timer);
      else void poll();
    },

    async handle(action, payload) {
      const p = (typeof payload === "object" && payload !== null && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
      switch (action) {
        case "state":
          return state();
        case "refresh":
          await poll();
          return state();
        case "discover":
          found = await deps.discover();
          push();
          return state();
        case "server":
          await guarded(() => setServer(p.address));
          return state();
        case "link":
          await startQuick();
          return state();
        case "sign-out":
          await signOut(p.server === true);
          return state();
        case "settings":
          for (const k of Object.keys(DEFAULTS) as (keyof JfSettings)[]) if (typeof p[k] === "boolean") settings = { ...settings, [k]: p[k] };
          saveSettings();
          push();
          return state();
        case "target":
          picked = p.player === HERE ? HERE : playerOf(p.player).deviceId;
          // One thing at a time: what played here stops, where it was is kept by the server.
          if (picked !== HERE) await here.stop();
          saveSettings();
          push();
          return state();
        case "command":
          await guarded(async () => command(p));
          // The player needs a moment to do it and to tell the server.
          schedule(600);
          return null;
        case "play": {
          const r = await guarded(() => play(p));
          schedule(1000);
          return r;
        }
        case "here":
          await guarded(() => here.said(p));
          return state();
        case "home":
          return guarded(home);
        case "browse":
          return guarded(() => browse(p));
        case "detail":
          return guarded(() => detail(p));
        case "mark":
          return guarded(async () => {
            const { api: a, userId } = signedIn();
            if (typeof p.value !== "boolean" || (p.what !== "played" && p.what !== "favorite")) throw invalid();
            await a.send(p.value ? "POST" : "DELETE", `/${p.what === "played" ? "UserPlayedItems" : "UserFavoriteItems"}/${id(p.id)}`, { userId });
            return null;
          });
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },

    /** Pictures and what plays here, fetched from the server: the Edge never needs its address, and they work over https too. */
    async http(subPath: string, req: IncomingMessage, res: ServerResponse) {
      if (await here.http(subPath, req, res)) return true;
      // hls.js, for the streams the server converts: the page loads it when one plays (the store only serves view.js).
      if (subPath === "/hls.js" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
        res.end(await fs.promises.readFile(resourcePath("hls.js")));
        return true;
      }
      const want = req.method === "GET" ? readImg(subPath) : undefined;
      if (!want) return false;
      const tag = new URL(req.url ?? "/", "http://localhost").searchParams.get("tag") ?? "";
      try {
        const { api: a } = signedIn();
        const r = await a.raw(`/Items/${want.id}/Images/${want.type}`, { maxWidth: want.width, quality: 88, tag: /^[\w-]{1,128}$/.test(tag) ? tag : undefined });
        const type = r.headers.get("content-type") ?? "";
        if (!/^image\/(jpeg|png|webp|gif|avif)$/i.test(type)) throw new Error("not a picture");
        const body = Buffer.from(await r.arrayBuffer());
        // The tag changes with the picture: the page may keep it.
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=604800", "X-Content-Type-Options": "nosniff" });
        res.end(body);
      } catch {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
      }
      return true;
    },
  };
}

export default (): HubModule => createJellyfin();
