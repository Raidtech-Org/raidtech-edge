import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { MediaLink } from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import { parseYtmQueue, type RawQueueItem } from "./queue.ts";

/** Windows media session id of YouTube Music (th-ch/youtube-music, "Pear Desktop"). */
export const isYtm = (sessionId: string) => /^com\.github\.th-ch\.youtube-music$/i.test(sessionId);

/** Name the hub asks YouTube Music to allow (shown in its dialog). */
const CLIENT_ID = "raidtech-edge-hub";
const DEFAULT_PORT = 26538;

export interface PluginConfig {
  enabled: boolean;
  port: number;
  /** "NONE": no token needed. */
  auth: string;
  /** The "Precise volume" plugin is on. */
  precise: boolean;
  /**
   * The volume bar's value saved by "Precise volume": the number the user sees in YouTube Music, even
   * with "Exponential volume" on. It saves a move of the bar only when it is more than 4 away from the
   * saved value (its own wheel and arrow keys always save).
   */
  savedVolume?: number;
  /** The "Exponential volume" plugin is on: the API reports the volume after a curve (bar 50 -> 20). */
  exponential: boolean;
}

/** The "API Server" plugin's settings and the volume plugins, from YouTube Music's own config file. */
export function readPluginConfig(configFile: string): PluginConfig | undefined {
  try {
    type Plugin = { enabled?: boolean; port?: number; authStrategy?: string; savedVolume?: number };
    const cfg = JSON.parse(fs.readFileSync(configFile, "utf8")) as { plugins?: Record<string, Plugin> };
    const p = cfg.plugins?.["api-server"];
    const precise = cfg.plugins?.["precise-volume"];
    const saved = precise?.savedVolume;
    const out: PluginConfig = {
      enabled: !!p?.enabled,
      port: Number.isInteger(p?.port) && p!.port! > 0 && p!.port! < 65536 ? p!.port! : DEFAULT_PORT,
      auth: p?.authStrategy ?? "AUTH_AT_FIRST",
      precise: !!precise?.enabled,
      exponential: !!cfg.plugins?.["exponential-volume"]?.enabled,
    };
    if (typeof saved === "number" && Number.isFinite(saved)) out.savedVolume = Math.round(Math.max(0, Math.min(100, saved)));
    return out;
  } catch {
    return undefined;
  }
}

/**
 * YouTube Music's bar -> the volume its API reports with "Exponential volume" on, measured on
 * YouTube Music 3.x (setting the bar through the API, reading it back).
 */
const EXPONENTIAL_CURVE: readonly (readonly [bar: number, api: number])[] = [
  [0, 0], [5, 1], [10, 2], [15, 3], [20, 5], [25, 6], [30, 8], [40, 13], [50, 20],
  [60, 29], [70, 40], [75, 47], [80, 55], [90, 74], [95, 86], [100, 100],
];

/** The bar's value for a volume the API reported with "Exponential volume" on. */
export function barFromExponential(api: number): number {
  if (api <= 0) return 0;
  for (let i = 1; i < EXPONENTIAL_CURVE.length; i++) {
    const [b0, a0] = EXPONENTIAL_CURVE[i - 1]!;
    const [b1, a1] = EXPONENTIAL_CURVE[i]!;
    if (api <= a1) return Math.round(b0 + ((api - a0) / (a1 - a0)) * (b1 - b0));
  }
  return 100;
}

/** null: follow YouTube Music's own plugin switch. */
export interface YtmCompat {
  precise: boolean | null;
  exponential: boolean | null;
}

/** How long a volume set from the Edge wins over what YouTube Music reports (its file is written after 1 s). */
const HOLD_MS = 2500;

/** A bigger version of a YouTube Music artwork URL (lh3 images carry their size in the URL). */
export function biggerArt(url: string): string {
  return url.replace(/=w\d+-h\d+(-[a-z0-9-]*)?$/i, "=w1200-h1200-l90-rj").replace(/=s\d+(-[a-z0-9-]*)?$/i, "=s1200");
}

export interface YtmSong {
  title: string;
  artist: string;
  imageSrc?: string | null;
}

/**
 * YouTube Music's local API ("API Server" plugin): its own volume and the song's full-size artwork.
 * The user enables the plugin in YouTube Music, then allows the hub once in the dialog it shows.
 */
export class YtmClient {
  private token?: string;
  private tokenFile: string;
  private configFile: string;
  private fetchImpl: typeof fetch;
  private connecting = false;
  private lastError = "";
  link: MediaLink = { app: "ytm", status: "off" };
  volume?: { volume: number; mute: boolean };
  /** Compatibility with the volume plugins (the user's choice, null: follow YouTube Music). */
  compat: YtmCompat = { precise: null, exponential: null };
  /** What the hub set last. */
  private mine?: { volume: number; mute: boolean; at: number; read?: boolean };
  /** The last API volume and saved bar value read: a change tells who moved the volume. */
  private lastApi?: number;
  private lastSaved?: number;
  /** When the API's volume changed without a new saved value. */
  private apiMovedAt?: number;
  /** The API reported a real volume once: its cache is filled. */
  private apiSeen = false;

  constructor(dir: string, opts: { configFile?: string; fetch?: typeof fetch } = {}) {
    this.tokenFile = path.join(dir, "youtube-music.json");
    this.configFile = opts.configFile ?? path.join(process.env.APPDATA ?? "", "YouTube Music", "config.json");
    this.fetchImpl = opts.fetch ?? fetch;
    try {
      this.token = (JSON.parse(fs.readFileSync(this.tokenFile, "utf8")) as { token?: string }).token;
    } catch {
      /* not linked yet */
    }
  }

  private plugin(): PluginConfig {
    return readPluginConfig(this.configFile) ?? { enabled: false, port: DEFAULT_PORT, auth: "AUTH_AT_FIRST", precise: false, exponential: false };
  }

  /** The volume plugins as YouTube Music has them; undefined if its config cannot be read. */
  detected(): { precise: boolean; exponential: boolean } | undefined {
    const p = readPluginConfig(this.configFile);
    return p && { precise: p.precise, exponential: p.exponential };
  }

  /** New compatibility settings: the next read starts afresh. */
  setCompat(compat: YtmCompat) {
    this.compat = { ...compat };
    this.lastApi = this.lastSaved = this.apiMovedAt = this.mine = undefined;
  }

  /** What the hub uses: the user's choice, else YouTube Music's own switch. */
  effective(plugin = this.plugin()): { precise: boolean; exponential: boolean } {
    return { precise: this.compat.precise ?? plugin.precise, exponential: this.compat.exponential ?? plugin.exponential };
  }

  private async call(method: "GET" | "POST" | "PATCH" | "DELETE", route: string, body?: unknown, timeoutMs = 3000): Promise<Response> {
    const { port } = this.plugin();
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return this.fetchImpl(`http://127.0.0.1:${port}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  private set(status: MediaLink["status"], message?: string) {
    this.link = message ? { app: "ytm", status, message } : { app: "ytm", status };
    if (status !== "ready") this.volume = undefined;
  }

  /** Reads the player's volume; updates `link` and `volume`. */
  async refresh(): Promise<void> {
    if (this.connecting) return;
    const plugin = this.plugin();
    if (!plugin.enabled) return this.set("off");
    if (!this.token && plugin.auth !== "NONE") return this.set("unauthorized");
    try {
      const res = await this.call("GET", "/api/v1/volume");
      if (res.status === 401) {
        this.token = undefined;
        return this.set("unauthorized");
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const v = (await res.json()) as { state?: number; isMuted?: boolean };
      const reported = { volume: Math.round(Math.max(0, Math.min(100, Number(v.state) || 0))), mute: !!v.isMuted };
      this.lastError = "";
      this.volume = this.barVolume(plugin, reported);
      // The plugin answers {0, not muted} until YouTube Music tells it the volume, which it does only
      // when its player starts: with the plugin turned on later, it says 0 whatever the real volume.
      const mine = this.mine;
      const stuck = !this.apiSeen && !!mine && mine.volume > 0 && Date.now() - mine.at > 3000 && this.lastSaved === undefined;
      this.set("ready", stuck ? tr("YouTube Music does not report its volume: restart YouTube Music", "YouTube Music ne donne pas son volume : redémarre YouTube Music") : undefined);
    } catch (err) {
      // Plugin enabled but nothing answers: YouTube Music was just started, or the port changed.
      this.lastError = (err as Error).message;
      this.set("error", tr("YouTube Music's API Server does not answer", "L'API Server de YouTube Music ne répond pas"));
    }
  }

  /**
   * The number YouTube Music's bar shows. Its API reports the player's volume: the bar's value, or
   * with "Exponential volume" the bar after a curve. "Precise volume" saves the bar's own value, but
   * not a move of 4 or less. So: a new saved value wins; else a new API value (a small move in
   * YouTube Music) is turned back into the bar's value; else the last known value stays, which keeps
   * what the Edge set exactly.
   */
  private barVolume(plugin: PluginConfig, reported: { volume: number; mute: boolean }): { volume: number; mute: boolean } {
    const now = Date.now();
    const use = this.effective(plugin);
    const saved = use.precise ? plugin.savedVolume : undefined;
    const api = reported.volume;
    if (api > 0 || reported.mute) this.apiSeen = true;
    const fromApi = use.exponential ? barFromExponential(api) : api;
    const known = this.volume?.volume;
    // The first read after a set is always ours, however late it comes.
    const mine = this.mine && (now - this.mine.at < HOLD_MS || !this.mine.read) ? this.mine : undefined;
    if (mine) mine.read = true;
    // A 0 from a plugin whose cache was never filled is not a move.
    const apiMoved = api !== this.lastApi && this.apiSeen;
    let volume: number;
    if (mine) {
      // Just set from the Edge: YouTube Music is still catching up.
      volume = mine.volume;
      this.lastApi = api;
      this.apiMovedAt = undefined;
    } else if (saved !== undefined && saved !== this.lastSaved) {
      volume = saved;
      this.lastApi = api;
      this.apiMovedAt = undefined;
    } else if (apiMoved && saved !== undefined) {
      // "Precise volume" writes its file 1 s after a move, and its wheel and arrow keys make the API
      // report the bar's value without the curve: wait for the file before trusting the API.
      this.apiMovedAt ??= now;
      if (now - this.apiMovedAt >= HOLD_MS) {
        volume = fromApi;
        this.lastApi = api;
        this.apiMovedAt = undefined;
      } else {
        volume = known ?? saved;
      }
    } else if (apiMoved) {
      volume = fromApi;
      this.lastApi = api;
    } else {
      volume = known ?? saved ?? fromApi;
      this.lastApi ??= api;
      this.apiMovedAt = undefined;
    }
    this.lastSaved = saved;
    return { volume, mute: mine ? mine.mute : reported.mute };
  }

  /** Asks YouTube Music for a token: it shows an "allow" dialog on the PC. */
  async connect(): Promise<void> {
    const plugin = this.plugin();
    if (!plugin.enabled) {
      this.set("off");
      return;
    }
    this.connecting = true;
    this.set("connecting");
    try {
      const res = await this.call("POST", `/auth/${CLIENT_ID}`, undefined, 120_000);
      if (res.status === 403) {
        this.set("unauthorized", tr("Refused in YouTube Music", "Refusé dans YouTube Music"));
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { accessToken } = (await res.json()) as { accessToken?: string };
      if (!accessToken) throw new Error("no token");
      this.token = accessToken;
      await fsp.writeFile(this.tokenFile, JSON.stringify({ token: accessToken }), "utf8");
    } catch (err) {
      this.lastError = (err as Error).message;
      this.set("error", tr("YouTube Music did not answer", "YouTube Music n'a pas répondu"));
      return;
    } finally {
      this.connecting = false;
    }
    await this.refresh();
  }

  async setVolume(volume?: number, mute?: boolean): Promise<void> {
    if (this.link.status !== "ready") throw new Error("not linked");
    if (volume !== undefined) {
      const res = await this.call("POST", "/api/v1/volume", { volume: Math.round(Math.max(0, Math.min(100, volume))) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (this.volume) this.volume.volume = Math.round(volume);
    }
    if (mute !== undefined && this.volume && mute !== this.volume.mute) {
      const res = await this.call("POST", "/api/v1/toggle-mute");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.volume.mute = mute;
    }
    if (this.volume) this.mine = { ...this.volume, at: Date.now() };
  }

  /** The queue as YouTube Music shows it ("Up next"), with the track playing now marked. */
  async queue(): Promise<RawQueueItem[]> {
    if (this.link.status !== "ready") throw new Error("not linked");
    const res = await this.call("GET", "/api/v1/queue", undefined, 10_000);
    if (res.status === 204) return [];
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseYtmQueue(await res.json());
  }

  /** Plays the track at this place of the queue. */
  async playIndex(index: number): Promise<void> {
    if (this.link.status !== "ready") throw new Error("not linked");
    const res = await this.call("PATCH", "/api/v1/queue", { index });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  /** Removes the track at this place of the queue. */
  async removeIndex(index: number): Promise<void> {
    if (this.link.status !== "ready") throw new Error("not linked");
    const res = await this.call("DELETE", `/api/v1/queue/${index}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  /** The current song, with its full-size artwork URL. */
  async song(): Promise<YtmSong | undefined> {
    if (this.link.status !== "ready") return undefined;
    try {
      const res = await this.call("GET", "/api/v1/song");
      if (res.status !== 200) return undefined;
      const s = (await res.json()) as YtmSong;
      return { title: s.title ?? "", artist: s.artist ?? "", imageSrc: s.imageSrc ? biggerArt(s.imageSrc) : null };
    } catch {
      return undefined;
    }
  }

  get error() {
    return this.lastError;
  }
}
