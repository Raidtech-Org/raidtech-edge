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

interface PluginConfig {
  enabled: boolean;
  port: number;
  /** "NONE": no token needed. */
  auth: string;
  /**
   * The volume bar's value saved by the "Precise volume" plugin. With "Exponential volume" on, the API
   * reports the volume after its curve (bar 50 -> 20), so this is the number the user sees.
   */
  barVolume?: number;
}

/** The "API Server" plugin's settings, from YouTube Music's own config file. */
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
    };
    if (precise?.enabled && typeof saved === "number" && Number.isFinite(saved)) out.barVolume = Math.round(Math.max(0, Math.min(100, saved)));
    return out;
  } catch {
    return undefined;
  }
}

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
  /** What the hub set last: shown while YouTube Music does not report its own volume. */
  private mine?: { volume: number; mute: boolean; at: number };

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
    return readPluginConfig(this.configFile) ?? { enabled: false, port: DEFAULT_PORT, auth: "AUTH_AT_FIRST" };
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
      // The plugin answers {0, not muted} until YouTube Music tells it the volume, which it does only
      // when its player starts: with the plugin turned on later, it says 0 whatever the real volume.
      // "Precise volume" saves the bar's own value: right even with "Exponential volume" on.
      // Just after a change from the Edge, its file may not be written yet: keep what we set.
      if (plugin.barVolume !== undefined) {
        const recent = this.mine && Date.now() - this.mine.at < 3000 ? this.mine : undefined;
        this.volume = { volume: recent ? recent.volume : plugin.barVolume, mute: recent ? recent.mute : reported.mute };
        this.set("ready");
        return;
      }
      const unknown = reported.volume === 0 && !reported.mute;
      if (!unknown) this.mine = undefined;
      const mine = this.mine;
      if (unknown && mine) {
        this.volume = { volume: mine.volume, mute: mine.mute };
        // Still 0 well after we changed it: YouTube Music does not report it.
        const stale = mine.volume > 0 && Date.now() - mine.at > 3000;
        this.set("ready", stale ? tr("YouTube Music does not report its volume: restart YouTube Music", "YouTube Music ne donne pas son volume : redémarre YouTube Music") : undefined);
      } else {
        this.volume = reported;
        this.set("ready");
      }
    } catch (err) {
      // Plugin enabled but nothing answers: YouTube Music was just started, or the port changed.
      this.lastError = (err as Error).message;
      this.set("error", tr("YouTube Music's API Server does not answer", "L'API Server de YouTube Music ne répond pas"));
    }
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
