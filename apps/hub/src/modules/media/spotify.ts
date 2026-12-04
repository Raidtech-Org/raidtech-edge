import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { HUB_PORT, type MediaLink } from "@raidtech/protocol";
import { tr } from "../../i18n.ts";
import { parseSpotifyPlaylists, parseSpotifyQueue, type RawPlaylist, type RawQueueItem } from "./queue.ts";

/** An error whose message the Edge can show as is. */
export class SpotifyError extends Error {}

/** Windows media session id of Spotify (desktop installer or Microsoft Store). */
export const isSpotify = (sessionId: string) => /^spotify\.exe$|^SpotifyAB\.SpotifyMusic_[^!]+!Spotify$/i.test(sessionId);

/** Must be added, exactly, to the Redirect URIs of the user's Spotify app (docs/SPOTIFY.md). */
export const REDIRECT_URI = `http://127.0.0.1:${HUB_PORT}/m/media/spotify/callback`;
const SCOPES = "user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative";
const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";

interface Tokens {
  clientId: string;
  access: string;
  refresh: string;
  /** Epoch ms. */
  expires: number;
}

export interface SpotifyPlayer {
  volume?: number;
  supportsVolume: boolean;
  title?: string;
  artist?: string;
  /** Biggest album image. */
  image?: string;
}

export const configTemplate = () =>
  JSON.stringify(
    {
      clientId: "",
      _help: [
        "Spotify: see docs/PLAYERS.md on GitHub (raidoudou/raidtech-edge).",
        "1. https://developer.spotify.com/dashboard > Create app (Web API).",
        `2. Redirect URI: ${REDIRECT_URI}`,
        "3. Paste the app's Client ID above, save, then tap Link on the Xeneon.",
      ],
    },
    null,
    2,
  ) + "\n";

/** Spotify Web API with the user's own Spotify app (PKCE: no client secret). Volume needs Premium. */
export class SpotifyClient {
  private configFile: string;
  private tokenFile: string;
  private fetchImpl: typeof fetch;
  private openUrl: (url: string) => void;
  private tokens?: Tokens;
  private pending?: { state: string; verifier: string; clientId: string };
  /** Volume before "mute" (Spotify has no mute: volume 0). */
  private beforeMute?: number;
  link: MediaLink = { app: "spotify", status: "unconfigured" };
  player?: SpotifyPlayer;

  constructor(dir: string, opts: { fetch?: typeof fetch; openUrl: (url: string) => void }) {
    this.configFile = path.join(dir, "spotify.json");
    this.tokenFile = path.join(dir, "spotify-tokens.json");
    this.fetchImpl = opts.fetch ?? fetch;
    this.openUrl = opts.openUrl;
    if (!fs.existsSync(this.configFile)) fs.writeFileSync(this.configFile, configTemplate(), "utf8");
    try {
      this.tokens = JSON.parse(fs.readFileSync(this.tokenFile, "utf8")) as Tokens;
    } catch {
      /* not linked yet */
    }
  }

  get configPath() {
    return this.configFile;
  }

  private clientId(): string | undefined {
    try {
      const id = (JSON.parse(fs.readFileSync(this.configFile, "utf8")) as { clientId?: unknown }).clientId;
      return typeof id === "string" && /^[a-z0-9]{32}$/i.test(id.trim()) ? id.trim() : undefined;
    } catch {
      return undefined;
    }
  }

  private set(status: MediaLink["status"], message?: string) {
    this.link = message ? { app: "spotify", status, message } : { app: "spotify", status };
    if (status !== "ready") this.player = undefined;
  }

  private async saveTokens(t: Tokens | undefined) {
    this.tokens = t;
    if (t) await fsp.writeFile(this.tokenFile, JSON.stringify(t), "utf8");
    else await fsp.rm(this.tokenFile, { force: true });
  }

  private async tokenRequest(params: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in: number }> {
    const res = await this.fetchImpl(`${ACCOUNTS}/api/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`token: HTTP ${res.status}`);
    return res.json() as Promise<{ access_token: string; refresh_token?: string; expires_in: number }>;
  }

  private async accessToken(): Promise<string | undefined> {
    const clientId = this.clientId();
    const t = this.tokens;
    if (!clientId || !t || t.clientId !== clientId) return undefined;
    if (Date.now() < t.expires - 60_000) return t.access;
    try {
      const r = await this.tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: clientId });
      await this.saveTokens({ clientId, access: r.access_token, refresh: r.refresh_token ?? t.refresh, expires: Date.now() + r.expires_in * 1000 });
      return this.tokens!.access;
    } catch {
      await this.saveTokens(undefined);
      return undefined;
    }
  }

  private async api(method: "GET" | "PUT", route: string, body?: unknown): Promise<Response | undefined> {
    const token = await this.accessToken();
    if (!token) return undefined;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return this.fetchImpl(API + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  }

  /** GET that answers JSON, or a SpotifyError the Edge shows. */
  private async getJson(route: string): Promise<unknown> {
    const res = await this.api("GET", route).catch(() => {
      throw new SpotifyError(tr("Spotify does not answer (no internet?)", "Spotify ne répond pas (pas d'internet ?)"));
    });
    if (!res) throw new SpotifyError(tr("Link Spotify first", "Relie d'abord Spotify"));
    if (res.status === 204) return null;
    if (res.status === 401 || res.status === 403) {
      throw new SpotifyError(tr("Link Spotify again: the Xeneon needs a new permission", "Relie Spotify à nouveau : le Xeneon a besoin d'une nouvelle autorisation"));
    }
    if (!res.ok) throw new SpotifyError(`Spotify: HTTP ${res.status}`);
    return res.json();
  }

  /** The track playing now, then the next ones (Spotify gives about 20; no jumping or removing). */
  async queue(): Promise<RawQueueItem[]> {
    return parseSpotifyQueue(await this.getJson("/me/player/queue"));
  }

  /** The user's playlists (owned and followed). */
  async playlists(): Promise<RawPlaylist[]> {
    return parseSpotifyPlaylists(await this.getJson("/me/playlists?limit=50"));
  }

  /** Starts a playlist on the active Spotify device. Needs Premium. */
  async playPlaylist(id: string): Promise<void> {
    const res = await this.api("PUT", "/me/player/play", { context_uri: `spotify:playlist:${id}` }).catch(() => {
      throw new SpotifyError(tr("Spotify does not answer (no internet?)", "Spotify ne répond pas (pas d'internet ?)"));
    });
    if (!res) throw new SpotifyError(tr("Link Spotify first", "Relie d'abord Spotify"));
    if (res.status === 403) throw new SpotifyError(tr("Starting a playlist needs Spotify Premium", "Lancer une playlist demande Spotify Premium"));
    if (res.status === 404) throw new SpotifyError(tr("Open Spotify on the PC first", "Ouvre d'abord Spotify sur le PC"));
    if (!res.ok) throw new SpotifyError(`Spotify: HTTP ${res.status}`);
  }

  async refresh(): Promise<void> {
    if (this.link.status === "connecting") return;
    if (!this.clientId()) return this.set("unconfigured");
    let res: Response | undefined;
    try {
      res = await this.api("GET", "/me/player");
    } catch {
      return this.set("error", tr("Spotify does not answer (no internet?)", "Spotify ne répond pas (pas d'internet ?)"));
    }
    if (!res) return this.set("unauthorized");
    if (res.status === 401) {
      await this.saveTokens(undefined);
      return this.set("unauthorized");
    }
    if (res.status === 204) {
      this.player = { supportsVolume: false };
      this.link = { app: "spotify", status: "ready" };
      return;
    }
    if (!res.ok) return this.set("error", `Spotify: HTTP ${res.status}`);
    const p = (await res.json()) as {
      device?: { volume_percent?: number | null; supports_volume?: boolean };
      item?: { name?: string; artists?: { name: string }[]; album?: { images?: { url: string; width?: number }[] } };
    };
    const images = [...(p.item?.album?.images ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    this.player = {
      supportsVolume: p.device?.supports_volume !== false && typeof p.device?.volume_percent === "number",
      ...(typeof p.device?.volume_percent === "number" && { volume: p.device.volume_percent }),
      ...(p.item?.name && { title: p.item.name }),
      ...(p.item?.artists?.length && { artist: p.item.artists.map((a) => a.name).join(", ") }),
      ...(images[0] && { image: images[0].url }),
    };
    if (this.player.volume && this.player.volume > 0) this.beforeMute = undefined;
    this.link = { app: "spotify", status: "ready" };
  }

  get volume(): { volume: number; mute: boolean } | undefined {
    const v = this.player?.volume;
    if (!this.player?.supportsVolume || v === undefined) return undefined;
    return this.beforeMute !== undefined && v === 0 ? { volume: this.beforeMute, mute: true } : { volume: v, mute: false };
  }

  async setVolume(volume?: number, mute?: boolean): Promise<void> {
    const cur = this.volume;
    if (!cur) throw new Error("no volume");
    let target = volume ?? cur.volume;
    if (mute === true) {
      this.beforeMute = target;
      target = 0;
    } else if (mute === false || (volume !== undefined && cur.mute)) {
      this.beforeMute = undefined;
    } else if (cur.mute) {
      // Moving the bar of a muted player only changes the volume it comes back to.
      this.beforeMute = target;
      target = 0;
    }
    const res = await this.api("PUT", `/me/player/volume?volume_percent=${Math.round(Math.max(0, Math.min(100, target)))}`);
    if (!res) throw new Error("not linked");
    if (res.status === 403) {
      this.set("error", tr("Changing Spotify's volume needs Spotify Premium", "Changer le volume de Spotify demande Spotify Premium"));
      throw new Error("premium");
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (this.player) this.player.volume = Math.round(target);
  }

  /** Opens Spotify's sign-in page in the PC's browser; it comes back to the hub's callback. */
  connect(): void {
    const clientId = this.clientId();
    if (!clientId) return this.set("unconfigured");
    const verifier = crypto.randomBytes(48).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const state = crypto.randomBytes(16).toString("hex");
    this.pending = { state, verifier, clientId };
    const q = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: REDIRECT_URI,
      code_challenge_method: "S256",
      code_challenge: challenge,
      scope: SCOPES,
      state,
    });
    this.set("connecting");
    this.openUrl(`${ACCOUNTS}/authorize?${q}`);
    // Abandoned in the browser: back to "unauthorized" after a while.
    setTimeout(() => {
      if (this.pending?.state === state) {
        this.pending = undefined;
        if (this.link.status === "connecting") this.set("unauthorized");
      }
    }, 5 * 60_000).unref();
  }

  /** The browser comes back here after the sign-in. Returns the text of the page shown. */
  async callback(query: URLSearchParams): Promise<string> {
    const p = this.pending;
    if (!p || query.get("state") !== p.state) return tr("This sign-in link expired. Tap Connect on the Xeneon again.", "Ce lien de connexion a expiré. Touche Connecter sur le Xeneon à nouveau.");
    this.pending = undefined;
    const code = query.get("code");
    if (!code) {
      this.set("unauthorized", tr("Sign-in cancelled", "Connexion annulée"));
      return tr("Sign-in cancelled.", "Connexion annulée.");
    }
    try {
      const r = await this.tokenRequest({ grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI, client_id: p.clientId, code_verifier: p.verifier });
      if (!r.refresh_token) throw new Error("no refresh token");
      await this.saveTokens({ clientId: p.clientId, access: r.access_token, refresh: r.refresh_token, expires: Date.now() + r.expires_in * 1000 });
    } catch {
      this.set("error", tr("Spotify refused the sign-in", "Spotify a refusé la connexion"));
      return tr("Spotify refused the sign-in. Check the Client ID and the Redirect URI.", "Spotify a refusé la connexion. Vérifie le Client ID et la Redirect URI.");
    }
    this.link = { app: "spotify", status: "ready" };
    await this.refresh().catch(() => {});
    return tr("Raidtech Edge is linked to Spotify. You can close this tab.", "Raidtech Edge est relié à Spotify. Tu peux fermer cet onglet.");
  }
}
