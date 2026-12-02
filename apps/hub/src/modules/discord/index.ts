import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DISCORD_ID, type DiscordState, type DiscordTogglePayload } from "@raidtech/protocol";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { DiscordIpc, RpcError } from "./ipc.ts";
import {
  AVATAR_ROUTE_RE,
  SCOPES,
  avatarPath,
  defaultDiscordConfig,
  displayName,
  parseDiscordConfig,
  parseTokens,
  toVoiceUser,
  tokensFromResponse,
  type DiscordConfig,
  type RpcUser,
  type RpcVoiceState,
  type StoredTokens,
} from "./state.ts";

const RETRY_MS = 5000;
/** After Discord rejected the application id: retry rarely (a config edit retries immediately). */
const REJECTED_RETRY_MS = 60_000;
const REFRESH_MARGIN_MS = 24 * 3600_000;
const AUTHORIZE_TIMEOUT_MS = 5 * 60_000;
const TOKEN_URL = "https://discord.com/api/oauth2/token";
const AVATAR_CDN = "https://cdn.discordapp.com/avatars";
const CHANNEL_EVENTS = ["VOICE_STATE_CREATE", "VOICE_STATE_UPDATE", "VOICE_STATE_DELETE", "SPEAKING_START", "SPEAKING_STOP"];

interface RpcChannel {
  id: string;
  name?: string;
  guild_id?: string | null;
  voice_states?: RpcVoiceState[];
}

/**
 * Discord voice: current channel, who is speaking, mute/deafen.
 * Uses the local RPC pipe of the Discord desktop app with the user's own developer application
 * (RPC voice scopes are restricted to an application's owner and testers).
 */
export function createDiscordModule(): HubModule {
  let ctx: ModuleContext;
  let configPath = "";
  let tokensPath = "";
  let avatarDir = "";
  let configRaw = "";
  let config: DiscordConfig | undefined;
  let tokens: StoredTokens | undefined;
  let ipc: DiscordIpc | undefined;
  let connecting = false;
  let stopped = false;
  let retryTimer: NodeJS.Timeout | undefined;
  let reloadTimer: NodeJS.Timeout | undefined;
  let broadcastTimer: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;

  let state: Omit<DiscordState, "channel"> = { status: "unconfigured", mute: false, deaf: false };
  let channel: { id: string; name: string; guild?: string } | null = null;
  let subscribedChannel: string | undefined;
  let channelSeq = 0;
  const voiceStates = new Map<string, RpcVoiceState>();
  const speaking = new Set<string>();

  // --- state ---------------------------------------------------------------

  function snapshot(): DiscordState {
    return {
      ...state,
      channel: channel && {
        ...channel,
        users: [...voiceStates.values()]
          .map((vs) => toVoiceUser(vs, speaking.has(vs.user?.id ?? "")))
          .filter((u) => u !== undefined),
      },
    };
  }

  function scheduleBroadcast() {
    if (broadcastTimer) return;
    // Coalesce bursts (speaking start/stop, several voice states at once).
    broadcastTimer = setTimeout(() => {
      broadcastTimer = undefined;
      ctx.broadcast("state", snapshot());
    }, 40);
  }

  function set(partial: Partial<typeof state>) {
    state = { ...state, ...partial };
    scheduleBroadcast();
  }

  function resetVoice() {
    channel = null;
    subscribedChannel = undefined;
    voiceStates.clear();
    speaking.clear();
    channelSeq++;
  }

  // --- config & tokens -----------------------------------------------------

  async function loadConfig() {
    let text = "";
    try {
      text = await fsp.readFile(configPath, "utf8");
    } catch {
      /* missing: treated as empty */
    }
    if (text === configRaw && configRaw) return false;
    configRaw = text;
    let raw: unknown;
    try {
      raw = text ? JSON.parse(text) : {};
    } catch (err) {
      ctx.log.error(`discord.json: ${(err as Error).message}`);
      config = undefined;
      set({ status: "unconfigured", message: "discord.json n'est pas un JSON valide" });
      return true;
    }
    const parsed = parseDiscordConfig(raw);
    parsed.warnings.forEach((w) => ctx.log.warn(`discord.json ${w}`));
    config = parsed.config;
    tokens = undefined;
    if (config) {
      try {
        tokens = parseTokens(JSON.parse(await fsp.readFile(tokensPath, "utf8")), config.clientId);
      } catch {
        /* no tokens yet */
      }
    }
    set(config ? { status: "connecting", message: undefined } : { status: "unconfigured", message: parsed.warnings.join(" · ") || undefined });
    return true;
  }

  async function saveTokens(next: StoredTokens | undefined) {
    tokens = next;
    try {
      if (next) await fsp.writeFile(tokensPath, JSON.stringify(next), "utf8");
      else await fsp.rm(tokensPath, { force: true });
    } catch (err) {
      ctx.log.warn(`cannot write ${tokensPath}: ${(err as Error).message}`);
    }
  }

  async function tokenRequest(cfg: DiscordConfig, params: Record<string, string>): Promise<StoredTokens> {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(`OAuth2 Discord : ${String(body.error_description ?? body.error ?? `HTTP ${res.status}`)}`);
    return tokensFromResponse(cfg.clientId, body);
  }

  // --- connection ----------------------------------------------------------

  function scheduleRetry(ms = RETRY_MS) {
    clearTimeout(retryTimer);
    if (!stopped && config) retryTimer = setTimeout(connect, ms);
  }

  function disconnect() {
    clearTimeout(retryTimer);
    const conn = ipc;
    ipc = undefined;
    conn?.close();
    resetVoice();
  }

  async function connect() {
    clearTimeout(retryTimer);
    if (stopped || !config || ipc || connecting) return;
    const cfg = config;
    connecting = true;
    try {
      const conn = await DiscordIpc.connect(cfg.clientId);
      if (stopped || config !== cfg) {
        conn.close();
        return;
      }
      ipc = conn;
      ctx.log.info("connected to Discord");
      conn.on("dispatch", (evt: string, data: unknown) => onDispatch(conn, evt, data));
      conn.on("close", (reason: string) => {
        if (ipc !== conn) return;
        ipc = undefined;
        resetVoice();
        ctx.log.info(`Discord connection closed: ${reason}`);
        set({ status: "offline", user: undefined, message: undefined });
        scheduleRetry();
      });
      await login(conn, false);
    } catch (err) {
      const e = err as RpcError;
      if (ipc) {
        // Connected but setup failed midway.
        ctx.log.warn(`Discord setup failed: ${e.message}`);
        set({ status: "error", message: e.message });
      } else if (e.code >= 4000) {
        // Discord refused the handshake (e.g. 4000 "Invalid Client ID").
        ctx.log.warn(`Discord rejected the connection: ${e.code} ${e.message}`);
        set({ status: "error", message: `Discord refuse l'application : ${e.message}` });
        scheduleRetry(REJECTED_RETRY_MS);
      } else {
        if (state.status !== "offline") ctx.log.info("Discord not running, waiting for it…");
        set({ status: "offline", message: undefined });
        scheduleRetry();
      }
    } finally {
      connecting = false;
    }
  }

  /** Authenticates with stored tokens; with `interactive`, asks the user in Discord when there are none. */
  async function login(conn: DiscordIpc, interactive: boolean) {
    const cfg = config!;
    let t = tokens;
    if (t && t.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
      try {
        t = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: t.refreshToken });
        await saveTokens(t);
      } catch (err) {
        ctx.log.warn(`token refresh failed: ${(err as Error).message}`);
        t = undefined;
        await saveTokens(undefined);
      }
    }
    if (!t) {
      if (!interactive) {
        set({ status: "unauthorized" });
        return;
      }
      set({ status: "authorizing", message: undefined });
      const { code } = await conn.request<{ code: string }>(
        "AUTHORIZE",
        { client_id: cfg.clientId, scopes: SCOPES },
        { timeoutMs: AUTHORIZE_TIMEOUT_MS },
      );
      t = await tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri });
      await saveTokens(t);
      ctx.log.info("Discord authorization granted");
    }

    let auth: { user?: RpcUser };
    try {
      auth = await conn.request("AUTHENTICATE", { access_token: t.accessToken });
    } catch (err) {
      if (conn.isClosed) throw err;
      ctx.log.warn(`AUTHENTICATE failed: ${(err as Error).message}`);
      await saveTokens(undefined);
      set({ status: "unauthorized", message: "L'autorisation a expiré, autorise à nouveau." });
      return;
    }
    if (ipc !== conn) return;
    const u = auth.user;
    set({
      status: "ready",
      message: undefined,
      user: u ? { id: u.id, name: displayName(u), avatar: avatarPath(u.id, u.avatar) } : undefined,
    });
    ctx.log.info(`Discord ready${u ? ` as ${displayName(u)}` : ""}`);

    const vs = await conn.request<{ mute?: boolean; deaf?: boolean }>("GET_VOICE_SETTINGS");
    set({ mute: !!vs.mute, deaf: !!vs.deaf });
    await conn.subscribe("VOICE_SETTINGS_UPDATE");
    await conn.subscribe("VOICE_CHANNEL_SELECT");
    await showChannel(conn, await conn.request<RpcChannel | null>("GET_SELECTED_VOICE_CHANNEL"));
  }

  async function showChannel(conn: DiscordIpc, ch: RpcChannel | null) {
    const seq = ++channelSeq;
    const old = subscribedChannel;
    if (old && old !== ch?.id) {
      subscribedChannel = undefined;
      for (const evt of CHANNEL_EVENTS) conn.unsubscribe(evt, { channel_id: old }).catch(() => {});
    }
    voiceStates.clear();
    speaking.clear();
    channel = ch ? { id: ch.id, name: ch.name ?? "Salon vocal" } : null;
    for (const vs of ch?.voice_states ?? []) if (vs.user?.id) voiceStates.set(vs.user.id, vs);
    scheduleBroadcast();
    if (!ch) return;

    if (subscribedChannel !== ch.id) {
      subscribedChannel = ch.id;
      for (const evt of CHANNEL_EVENTS) await conn.subscribe(evt, { channel_id: ch.id });
    }
    if (ch.guild_id) {
      conn
        .request<{ name?: string }>("GET_GUILD", { guild_id: ch.guild_id })
        .then((g) => {
          if (seq === channelSeq && channel && g?.name) {
            channel.guild = g.name;
            scheduleBroadcast();
          }
        })
        .catch(() => {});
    }
  }

  async function selectChannel(conn: DiscordIpc, channelId: string | null | undefined) {
    if (!channelId) return showChannel(conn, null);
    const seq = ++channelSeq;
    const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: channelId });
    if (seq === channelSeq && ipc === conn) await showChannel(conn, ch);
  }

  function onDispatch(conn: DiscordIpc, evt: string, data: unknown) {
    if (ipc !== conn) return;
    const d = (data ?? {}) as Record<string, unknown>;
    switch (evt) {
      case "VOICE_SETTINGS_UPDATE":
        set({
          mute: typeof d.mute === "boolean" ? d.mute : state.mute,
          deaf: typeof d.deaf === "boolean" ? d.deaf : state.deaf,
        });
        return;
      case "VOICE_CHANNEL_SELECT":
        selectChannel(conn, d.channel_id as string | null).catch((err) => ctx.log.warn(`channel update failed: ${err.message}`));
        return;
      case "VOICE_STATE_CREATE":
      case "VOICE_STATE_UPDATE": {
        const vs = data as RpcVoiceState;
        if (channel && vs.user?.id) voiceStates.set(vs.user.id, vs);
        break;
      }
      case "VOICE_STATE_DELETE": {
        const id = (data as RpcVoiceState).user?.id;
        if (id) {
          voiceStates.delete(id);
          speaking.delete(id);
        }
        break;
      }
      case "SPEAKING_START":
      case "SPEAKING_STOP":
        if (typeof d.user_id === "string" && d.channel_id === channel?.id) {
          if (evt === "SPEAKING_START") speaking.add(d.user_id);
          else speaking.delete(d.user_id);
        }
        break;
      default:
        return;
    }
    scheduleBroadcast();
  }

  function readyConnection(): DiscordIpc {
    if (!ipc) throw new ModuleError("Discord n'est pas lancé");
    if (state.status !== "ready") throw new ModuleError("Discord n'est pas autorisé");
    return ipc;
  }

  async function setVoice(key: "mute" | "deaf", payload: unknown) {
    const conn = readyConnection();
    const v = (payload as DiscordTogglePayload | undefined)?.value;
    const value = typeof v === "boolean" ? v : !state[key];
    const res = await conn.request<{ mute?: boolean; deaf?: boolean }>("SET_VOICE_SETTINGS", { [key]: value });
    set({ mute: res?.mute ?? state.mute, deaf: res?.deaf ?? state.deaf });
    return null;
  }

  // --- module --------------------------------------------------------------

  return {
    info: { id: DISCORD_ID, name: "Discord", version: "0.1.0" },

    async start(context) {
      ctx = context;
      configPath = path.join(ctx.dir, "discord.json");
      tokensPath = path.join(ctx.dir, "tokens.json");
      avatarDir = path.join(ctx.dir, "avatars");
      if (!fs.existsSync(configPath)) {
        await fsp.writeFile(configPath, JSON.stringify(defaultDiscordConfig(), null, 2) + "\n", "utf8");
        ctx.log.info(`created ${configPath}`);
      }
      await loadConfig();
      void connect();
      watcher = fs.watch(path.dirname(configPath), (_event, file) => {
        if (file !== "discord.json") return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(async () => {
          if (!(await loadConfig())) return;
          ctx.log.info("discord.json changed, reconnecting");
          disconnect();
          void connect();
        }, 300);
      });
    },

    stop() {
      stopped = true;
      watcher?.close();
      clearTimeout(reloadTimer);
      clearTimeout(broadcastTimer);
      disconnect();
    },

    async handle(action, payload) {
      switch (action) {
        case "state":
          return snapshot();
        case "authorize": {
          if (!config) throw new ModuleError("Configure d'abord discord.json");
          if (!ipc) throw new ModuleError("Discord n'est pas lancé");
          if (state.status === "authorizing" || state.status === "ready") return null;
          const conn = ipc;
          // Resolves when the user answers in Discord: report progress through "state" events.
          login(conn, true).catch((err: Error) => {
            if (ipc !== conn) return;
            ctx.log.warn(`authorization failed: ${err.message}`);
            const denied = err instanceof RpcError && err.code > 0;
            set({ status: "unauthorized", message: denied ? "Autorisation refusée dans Discord." : err.message });
          });
          return null;
        }
        case "mute":
          return setVoice("mute", payload);
        case "deafen":
          return setVoice("deaf", payload);
        default:
          throw new ModuleError(`unknown action "${action}"`);
      }
    },

    async http(subPath, _req, res) {
      const m = AVATAR_ROUTE_RE.exec(subPath);
      if (!m) return false;
      const file = path.join(avatarDir, `${m[1]}-${m[2]}.png`);
      let data = await fsp.readFile(file).catch(() => undefined);
      if (!data) {
        try {
          const r = await fetch(`${AVATAR_CDN}/${m[1]}/${m[2]}.png?size=128`, { signal: AbortSignal.timeout(8000) });
          if (r.ok) {
            data = Buffer.from(await r.arrayBuffer());
            await fsp.mkdir(avatarDir, { recursive: true });
            await fsp.writeFile(file, data);
          }
        } catch (err) {
          ctx.log.warn(`avatar download failed: ${(err as Error).message}`);
        }
      }
      if (!data) {
        res.writeHead(404);
        res.end();
      } else {
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" });
        res.end(data);
      }
      return true;
    },
  };
}
