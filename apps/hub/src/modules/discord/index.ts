import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  DISCORD_ID,
  type DiscordAnswerPayload,
  type DiscordAudioPayload,
  type DiscordChannelRef,
  type DiscordNotification,
  type DiscordPlaySoundPayload,
  type DiscordSendPayload,
  type DiscordSound,
  type DiscordChannelsPayload,
  type DiscordChatChannel,
  type DiscordChatPayload,
  type DiscordClearPayload,
  type DiscordDm,
  type DiscordFavoritePayload,
  type DiscordFriend,
  type DiscordFriendPayload,
  type DiscordPeoplePayload,
  type DiscordPinGuildPayload,
  type DiscordMoveFavoritePayload,
  type DiscordDmInfo,
  type DiscordDmMember,
  type DiscordMiniUser,
  type DiscordGuild,
  type DiscordGuildChannels,
  type DiscordJoinPayload,
  type DiscordMessage,
  type DiscordOpenLinkPayload,
  type DiscordPlaces,
  type DiscordProfileRef,
  type DiscordSaveProfilePayload,
  type DiscordState,
  type DiscordTogglePayload,
  type DiscordUserPayload,
  type DiscordVoiceChannelInfo,
  type DiscordVolumeProfile,
} from "@raidtech/protocol";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";
import { tr } from "../../i18n.ts";
import { DiscordIpc, RpcError } from "./ipc.ts";
import { DiscordKeyboard } from "./keys.ts";
import { createSaver, writeWhole } from "./files.ts";
import { VoiceWatch, matchRank, type Room, type SeenPerson } from "./voicewatch.ts";
import { MAX_PROFILES, cleanProfileName, mergePeople, parseProfiles, peopleOf } from "./profiles.ts";
import {
  cleanOutgoing,
  hasScopes,
  configProblem,
  toNotification,
  toSound,
  EMOJI_ROUTE_RE,
  IMAGE_ROUTE_RE,
  MEDIA_ROUTE_RE,
  MediaRegistry,
  SCOPES,
  avatarPath,
  clamp,
  defaultDiscordConfig,
  displayName,
  dmPeer,
  groupName,
  mergeMembers,
  moveById,
  rosterFromMessages,
  type DmMember,
  pushRecentGuild,
  messagePreview,
  maskSpoilers,
  upsertDm,
  MAX_FRIENDS,
  MAX_PINNED_GUILDS,
  guildIconPath,
  isSnowflake,
  parseDiscordConfig,
  parsePlaces,
  parseTokens,
  perceptualToAmplitude,
  pushRecent,
  toMessage,
  toVoiceUser,
  tokensFromResponse,
  type DiscordConfig,
  type Place,
  type PlacesFile,
  type RpcMessage,
  type RpcUser,
  type RpcVoiceState,
  type StoredTokens,
} from "./state.ts";

const RETRY_MS = 5000;
/** After Discord rejected the application id: retry rarely (a config edit retries immediately). */
const REJECTED_RETRY_MS = 60_000;
const REFRESH_MARGIN_MS = 24 * 3600_000;
const AUTHORIZE_TIMEOUT_MS = 5 * 60_000;
/** RPC error of AUTHENTICATE when Discord does not accept the token (any other error says nothing about it). */
const INVALID_TOKEN = 4009;
const MAX_MESSAGES = 100;
const PREVIEW_USERS = 6;
const TOKEN_URL = "https://discord.com/api/oauth2/token";
const CDN = "https://cdn.discordapp.com";
const VOICE_EVENTS = ["VOICE_STATE_CREATE", "VOICE_STATE_UPDATE", "VOICE_STATE_DELETE", "SPEAKING_START", "SPEAKING_STOP"];
const MESSAGE_EVENTS = ["MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"];
/** Discord channel types. */
const GUILD_TEXT = 0;
const GUILD_VOICE = 2;
const GUILD_ANNOUNCEMENT = 5;
const GUILD_STAGE = 13;
const DM = 1;
const GROUP_DM = 3;

interface RpcChannel {
  id: string;
  name?: string;
  type?: number;
  guild_id?: string | null;
  position?: number;
  user_limit?: number;
  voice_states?: RpcVoiceState[];
  messages?: RpcMessage[];
  /** DMs: the other members (not always sent over RPC). */
  recipients?: RpcUser[];
}

/**
 * Members of a DM as far as the channel tells: recipients (when sent), people in the call,
 * message authors, people added / removed (group system messages); `old` is what we knew.
 */
function membersOf(ch: RpcChannel, old: DmMember[] | undefined, selfId: string | undefined): DmMember[] {
  const { seen, gone } = rosterFromMessages(ch.messages);
  for (const u of ch.recipients ?? []) if (u?.id) seen.push({ id: u.id, name: displayName(u), avatar: avatarPath(u.id, u.avatar) });
  const inCall = new Set<string>();
  for (const vs of ch.voice_states ?? []) {
    if (!vs.user?.id) continue;
    inCall.add(vs.user.id);
    seen.push({ id: vs.user.id, name: displayName(vs.user, vs.nick), avatar: avatarPath(vs.user.id, vs.user.avatar) });
  }
  return mergeMembers(old, seen, selfId).filter((m) => inCall.has(m.id) || !gone.includes(m.id));
}

const DM_CALLS_MAX = 15;

interface RpcGuild {
  id?: string;
  name?: string;
  icon_url?: string | null;
}

interface RpcDevice {
  id?: string;
  name?: string;
}

interface RpcVoiceSettings {
  mute?: boolean;
  deaf?: boolean;
  input?: { volume?: number; device_id?: string; available_devices?: RpcDevice[] };
  output?: { volume?: number; device_id?: string; available_devices?: RpcDevice[] };
  mode?: { type?: string };
  noise_suppression?: boolean;
  echo_cancellation?: boolean;
  automatic_gain_control?: boolean;
}

/** One round of every server to see who is in voice: about this long, whatever their number. */
const WATCH_ROUND_MS = 15_000;
const WATCH_STEP_MIN_MS = 60;
const WATCH_STEP_MAX_MS = 5000;
/** Nobody watched for this long: what changed meanwhile is not news. */
const WATCH_STALE_MS = 60_000;
/** A search reads every server again unless it was just done. */
const SCAN_FRESH_MS = 10_000;
const MAX_PEOPLE = 60;

const MAX_NOTIFICATIONS = 50;
const RING_MS = 45_000;
/** While it rings: how often we look whether the caller is still there. */
const RING_CHECK_MS = 1500;

/** The token endpoint refused a request (`error` is OAuth2's code, e.g. "invalid_grant"). */
class OAuthError extends Error {
  error: string;
  constructor(error: string, message: string) {
    super(message);
    this.error = error;
  }
}

const devices = (list: RpcDevice[] | undefined) =>
  list?.filter((d) => typeof d.id === "string" && typeof d.name === "string").map((d) => ({ id: d.id!, name: d.name! }));

/**
 * Discord voice: current channel, who is speaking, mute/deafen, volumes, joining/leaving
 * channels, favorites/recents, and a chat panel (the voice channel's chat or a pinned
 * text channel; read-only: RPC cannot send messages).
 * Uses the local RPC pipe of the Discord desktop app with the user's own developer application
 * (RPC voice scopes are restricted to an application's owner and testers).
 */
export function createDiscordModule(): HubModule {
  let ctx: ModuleContext;
  let configPath = "";
  let tokensPath = "";
  let placesPath = "";
  let imageDir = "";
  let configRaw = "";
  let config: DiscordConfig | undefined;
  let tokens: StoredTokens | undefined;
  let ipc: DiscordIpc | undefined;
  let connecting = false;
  /** Setups that failed in a row: each one waits longer before the next. */
  let setupFailures = 0;
  let stopped = false;
  let retryTimer: NodeJS.Timeout | undefined;
  let reloadTimer: NodeJS.Timeout | undefined;
  let broadcastTimer: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;

  let state: Omit<DiscordState, "channel" | "chat" | "favorites" | "quietChannels" | "pinnedGuilds" | "recentGuilds"> = {
    status: "unconfigured",
    mute: false,
    deaf: false,
    inputVolume: 100,
    outputVolume: 100,
    mode: "voice",
    video: false,
    screenshare: false,
    inputDevices: [],
    outputDevices: [],
    noiseSuppression: false,
    echoCancellation: false,
    autoGain: false,
    unread: 0,
    ringing: null,
    missingScopes: false,
  };
  let notifications: DiscordNotification[] = [];
  /** Notifications not looked at yet (the bell's count). */
  const unreadIds = new Set<string>();
  let ringTimer: NodeJS.Timeout | undefined;
  const keyboard = new DiscordKeyboard();
  let ringCheck: NodeJS.Timeout | undefined;
  const guildNames = new Map<string, string>();
  /** Channel names, for the #channel mentions; whole servers at a time. */
  const channelNames = new Map<string, string>();
  const namedGuilds = new Set<string>();

  let profiles: DiscordVolumeProfile[] = [];
  let writeProfiles: () => Promise<void> = async () => {};
  /** People whose volume was already set in this call (by the profile or by hand): the profile leaves them alone. */
  const volumeDone = new Set<string>();
  let channel: { id: string; name: string; guildId?: string; guild?: string; guildIcon?: string; since: number } | null = null;
  let subscribedChannel: string | undefined;
  let channelSeq = 0;
  const voiceStates = new Map<string, RpcVoiceState>();
  const speaking = new Set<string>();

  /** Saves `places` (set once the folder is known). */
  let writePlaces: () => Promise<void> = async () => {};
  let places: PlacesFile = { favorites: [], recents: [], chat: null, pinnedGuilds: [], recentGuilds: [], dms: [], friends: [], quietChannels: [] };
  const watch = new VoiceWatch();
  let watchTimer: NodeJS.Timeout | undefined;
  /** Servers left to read in this round. */
  let watchQueue: RpcGuild[] = [];
  let watchStep = WATCH_STEP_MIN_MS;
  let watchedAt = 0;
  let scannedAt = 0;
  let scanning: Promise<void> | undefined;
  let chat: DiscordChatChannel | null = null;
  let chatSubscribed: string | undefined;
  let chatSeq = 0;
  let messages: DiscordMessage[] = [];
  const messageLinks = new Map<string, Set<string>>();
  /** Messages naming a channel we do not know yet, as Discord sent them. */
  const unnamed = new Map<string, RpcMessage>();
  const media = new MediaRegistry();

  // --- state ---------------------------------------------------------------

  function snapshot(): DiscordState {
    return {
      ...state,
      channel: channel && {
        id: channel.id,
        name: channel.name,
        guildId: channel.guildId,
        guild: channel.guild,
        guildIcon: channel.guildIcon,
        since: channel.since,
        users: [...voiceStates.values()]
          .map((vs) => toVoiceUser(vs, speaking.has(vs.user?.id ?? ""), state.user?.id))
          .filter((u) => u !== undefined),
      },
      chat,
      favorites: places.favorites.map((p) => p.id),
      quietChannels: places.quietChannels,
      pinnedGuilds: places.pinnedGuilds,
      recentGuilds: places.recentGuilds,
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

  function applyVoiceSettings(s: RpcVoiceSettings | undefined) {
    if (!s) return;
    const mode = s.mode?.type;
    set({
      mute: typeof s.mute === "boolean" ? s.mute : state.mute,
      deaf: typeof s.deaf === "boolean" ? s.deaf : state.deaf,
      inputVolume: clamp(s.input?.volume, 0, 100) ?? state.inputVolume,
      outputVolume: clamp(s.output?.volume, 0, 200) ?? state.outputVolume,
      mode: mode === "PUSH_TO_TALK" ? "ptt" : mode === "VOICE_ACTIVITY" ? "voice" : state.mode,
      inputDevices: devices(s.input?.available_devices) ?? state.inputDevices,
      outputDevices: devices(s.output?.available_devices) ?? state.outputDevices,
      inputDevice: s.input?.device_id ?? state.inputDevice,
      outputDevice: s.output?.device_id ?? state.outputDevice,
      noiseSuppression: s.noise_suppression ?? state.noiseSuppression,
      echoCancellation: s.echo_cancellation ?? state.echoCancellation,
      autoGain: s.automatic_gain_control ?? state.autoGain,
    });
  }

  /** Forgets everything the connection told us (Discord closed, or we reconnect). */
  function resetVoice() {
    stopWatch();
    clearTimeout(ringTimer);
    clearTimeout(ringCheck);
    volumeDone.clear();
    unnamed.clear();
    state = { ...state, ringing: null, video: false, screenshare: false, volumeProfile: undefined };
    channel = null;
    subscribedChannel = undefined;
    voiceStates.clear();
    speaking.clear();
    channelSeq++;
    chat = null;
    chatSubscribed = undefined;
    chatSeq++;
    messages = [];
    messageLinks.clear();
  }

  // --- files -----------------------------------------------------------------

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
      set({ status: "unconfigured", message: tr("discord.json is not valid JSON", "discord.json n'est pas un JSON valide") });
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
      if (next) await writeWhole(tokensPath, JSON.stringify(next));
      else await fsp.rm(tokensPath, { force: true });
    } catch (err) {
      ctx.log.warn(`cannot write ${tokensPath}: ${(err as Error).message}`);
    }
  }

  /** Reads channels.json; one that cannot be read is kept aside instead of being written over. */
  async function loadPlaces() {
    const text = await fsp.readFile(placesPath, "utf8").catch(() => undefined);
    if (text === undefined) return; // none yet
    try {
      places = parsePlaces(JSON.parse(text));
    } catch (err) {
      const aside = `${placesPath}.broken`;
      ctx.log.warn(`channels.json: ${(err as Error).message}; kept as ${aside}`);
      await fsp.rename(placesPath, aside).catch(() => {});
    }
  }

  async function savePlaces() {
    await writePlaces();
    ctx.broadcast("places-changed", null);
    scheduleBroadcast();
  }

  /** Updates the known DMs (see upsertDm), saves them and tells the widget. */
  function rememberDm(update: Parameters<typeof upsertDm>[1]) {
    const next = upsertDm(places.dms, update);
    if (next === places.dms) return;
    places.dms = next;
    ctx.broadcast("dms-changed", null);
    void writePlaces();
  }

  /** Puts a server first in the server column (recent servers). */
  function rememberGuild(guildId: string | undefined) {
    const next = pushRecentGuild(places.recentGuilds, guildId);
    if (next === places.recentGuilds) return;
    places.recentGuilds = next;
    scheduleBroadcast();
    void writePlaces();
  }

  async function tokenRequest(cfg: DiscordConfig, params: Record<string, string>): Promise<StoredTokens> {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new OAuthError(String(body.error ?? ""), `OAuth2 Discord: ${String(body.error_description ?? body.error ?? `HTTP ${res.status}`)}`);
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
      keyboard.pipe = conn.pipe;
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
        // Connected but setup failed midway: start over with a new connection.
        ctx.log.warn(`Discord setup failed: ${e.message}`);
        disconnect();
        set({ status: "error", user: undefined, message: e.message });
        scheduleRetry(Math.min(REJECTED_RETRY_MS, RETRY_MS * 2 ** setupFailures++));
      } else if (e.code >= 4000) {
        // Discord refused the handshake (e.g. 4000 "Invalid Client ID").
        ctx.log.warn(`Discord rejected the connection: ${e.code} ${e.message}`);
        set({ status: "error", message: configProblem("", e.message) ?? tr(`Discord refuses the application: ${e.message}`, `Discord refuse l'application : ${e.message}`) });
        scheduleRetry(REJECTED_RETRY_MS);
      } else {
        if (state.status !== "offline") ctx.log.info("Discord not running, waiting for it…");
        set({ status: "offline", message: undefined });
        scheduleRetry();
      }
    } finally {
      connecting = false;
      // discord.json changed meanwhile: its own connect() found us busy.
      if (config !== cfg && !ipc) scheduleRetry(0);
    }
  }

  /** Authenticates with stored tokens; with `interactive`, asks the user in Discord when there are none. */
  async function login(conn: DiscordIpc, interactive: boolean, force = false) {
    const cfg = config!;
    // force: ask again even with valid tokens (to grant the newer permissions).
    let t = force ? undefined : tokens;
    if (t && t.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
      try {
        t = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: t.refreshToken });
        await saveTokens(t);
      } catch (err) {
        ctx.log.warn(`token refresh failed: ${(err as Error).message}`);
        if (err instanceof OAuthError && err.error === "invalid_grant") {
          t = undefined; // revoked, or too old: only the user can give a new one
          await saveTokens(undefined);
        } else if (t.expiresAt <= Date.now()) {
          // No network yet (PC just started), Discord down, wrong secret: the authorization itself is still good.
          const wrong = err instanceof OAuthError ? configProblem(err.error, err.message) : undefined;
          throw new Error(wrong ?? tr("Cannot renew the authorization, trying again: ", "Impossible de renouveler l'autorisation, nouvel essai : ") + (err as Error).message);
        }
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
      ctx.log.info(`Discord authorization granted (${t.scopes.join(" ")})`);
    }

    let auth: { user?: RpcUser };
    try {
      auth = await conn.request("AUTHENTICATE", { access_token: t.accessToken });
    } catch (err) {
      if (conn.isClosed) throw err;
      const code = err instanceof RpcError ? err.code : -1;
      ctx.log.warn(`AUTHENTICATE failed: ${code} ${(err as Error).message}`);
      if (force) {
        // New token on a connection already signed in with the old one: sign in from a new connection.
        disconnect();
        set({ status: "connecting" });
        scheduleRetry(0);
        return;
      }
      if (code < 0) throw err; // no answer: says nothing about the token
      if (code === INVALID_TOKEN) await saveTokens(undefined);
      set({ status: "unauthorized", message: tr("The authorization expired, authorize again.", "L'autorisation a expiré, autorise à nouveau.") });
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

    set({ missingScopes: !hasScopes(t.scopes) });
    applyVoiceSettings(await conn.request<RpcVoiceSettings>("GET_VOICE_SETTINGS"));
    await conn.subscribe("VOICE_SETTINGS_UPDATE");
    await conn.subscribe("VOICE_CHANNEL_SELECT");
    // Extras: only with the newer permissions; never block the rest.
    const extra: [string, string][] = [
      ["NOTIFICATION_CREATE", "rpc.notifications.read"],
      ["VIDEO_STATE_UPDATE", "rpc.video.read"],
      ["SCREENSHARE_STATE_UPDATE", "rpc.screenshare.read"],
    ];
    for (const [evt, scope] of extra) {
      if (!t.scopes.includes(scope)) continue;
      await conn.subscribe(evt).catch((err: Error) => ctx.log.warn(`cannot subscribe ${evt}: ${err.message}`));
    }
    const seq = channelSeq;
    const selected = await conn.request<RpcChannel | null>("GET_SELECTED_VOICE_CHANNEL");
    // A channel joined while we were asking is newer than the answer.
    if (seq === channelSeq) await showChannel(conn, selected);
    setupFailures = 0;
    startWatch();
  }

  /**
   * Discord does not say when a caller gives up: look at who is in the conversation's call. It only counts once
   * someone was seen there (else we would cut a call Discord tells nothing about: that one ends after RING_MS).
   */
  function watchRinging(n: DiscordNotification, seen = false) {
    clearTimeout(ringCheck);
    ringCheck = setTimeout(async () => {
      const conn = ipc;
      if (!conn || state.ringing?.id !== n.id) return;
      const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: n.channelId }, { timeoutMs: 5000 }).catch(() => undefined);
      if (ipc !== conn || state.ringing?.id !== n.id) return;
      const there = !!ch?.voice_states?.length;
      if (ch && seen && !there) return stopRinging();
      watchRinging(n, seen || there);
    }, RING_CHECK_MS);
  }

  function stopRinging() {
    clearTimeout(ringCheck);
    clearTimeout(ringTimer);
    if (state.ringing) set({ ringing: null });
  }

  function onNotification(raw: unknown) {
    const n = toNotification(raw, media);
    if (!n) return;
    notifications = [n, ...notifications.filter((x) => x.id !== n.id)].slice(0, MAX_NOTIFICATIONS);
    unreadIds.add(n.id);
    syncUnread();
    if (n.direct) {
      const known = places.dms.find((d) => d.id === n.channelId);
      rememberDm({
        id: n.channelId,
        // In a known group the title is the sender, not the conversation: keep the group's name.
        name: known?.group ? undefined : n.title,
        icon: n.icon,
        preview: n.kind === "call" ? tr("📞 Call", "📞 Appel") : known?.group ? `${n.title}: ${n.body}` : n.body,
        lastAt: n.timestamp,
        // Counted even when it is the chat's conversation: the Edge may show something else ("seen" clears it).
        unread: "+1",
      });
    }
    if (n.kind === "call") {
      clearTimeout(ringTimer);
      set({ ringing: n });
      ringTimer = setTimeout(stopRinging, RING_MS);
      watchRinging(n);
    }
    ctx.broadcast("notification", n);
  }

  function syncUnread() {
    for (const id of unreadIds) if (!notifications.some((n) => n.id === id)) unreadIds.delete(id);
    const unread = Math.min(99, unreadIds.size);
    if (unread !== state.unread) set({ unread });
  }

  /** A conversation was read on the Edge: its notifications (and the DM's unread count) go away. */
  function markSeen(payload: unknown) {
    const id = (payload as DiscordChannelRef | undefined)?.channelId;
    if (!isSnowflake(id)) throw new ModuleError(tr("invalid conversation", "conversation invalide"));
    // An incoming call is not "read": it keeps its banner.
    const next = notifications.filter((n) => n.channelId !== id || n.kind === "call");
    if (next.length !== notifications.length) {
      notifications = next;
      syncUnread();
      ctx.broadcast("notifications", notifications);
    }
    const dm = places.dms.find((d) => d.id === id);
    if (dm?.unread) {
      places.dms = places.dms.map((d) => (d.id === id ? { ...d, unread: 0 } : d));
      ctx.broadcast("dms-changed", null);
      void writePlaces();
    }
    return null;
  }

  /** Empties the bell, or only one conversation: gone from the list, its DM no longer unread. A call still ringing stays. */
  function clearNotifications(payload: unknown) {
    const { channelId: id, direct } = (payload ?? {}) as DiscordClearPayload;
    if (id !== undefined && !isSnowflake(id)) throw new ModuleError(tr("invalid conversation", "conversation invalide"));
    const mine = (channelId: string) => id === undefined || channelId === id;
    const next = notifications.filter((n) => !mine(n.channelId) || (direct === true && !n.direct) || n.id === state.ringing?.id);
    if (next.length !== notifications.length) {
      notifications = next;
      syncUnread();
      ctx.broadcast("notifications", notifications);
    }
    if (places.dms.some((d) => d.unread && mine(d.id))) {
      places.dms = places.dms.map((d) => (d.unread && mine(d.id) ? { ...d, unread: 0 } : d));
      ctx.broadcast("dms-changed", null);
      void writePlaces();
    }
    return null;
  }

  // --- who is in voice -------------------------------------------------------

  const friendIds = () => new Set(places.friends.map((f) => f.id));
  const alertChannels = () => new Set(places.favorites.map((p) => p.id).filter((id) => !places.quietChannels.includes(id)));

  function friendList(): DiscordFriend[] {
    return places.friends.map((f) => ({ ...f, voice: watch.where(f.id) }));
  }

  function stopWatch() {
    clearTimeout(watchTimer);
    watchTimer = undefined;
    watchQueue = [];
    scannedAt = 0;
    const had = places.friends.some((f) => watch.where(f.id));
    watch.reset();
    if (had) ctx.broadcast("friends", friendList());
  }

  /** Goes round the servers for as long as there is someone, or a channel, to watch. */
  function startWatch() {
    if (watchTimer || stopped) return;
    if (!places.friends.length && !alertChannels().size) return;
    const conn = ipc;
    const step = async () => {
      if (!conn || ipc !== conn || state.status !== "ready") return void (watchTimer = undefined);
      if (!places.friends.length && !alertChannels().size) return stopWatch();
      try {
        if (ctx.clientCount() > 0) {
          if (watchedAt && Date.now() - watchedAt > WATCH_STALE_MS) watch.reset();
          watchedAt = Date.now();
          if (!watchQueue.length) await newRound(conn);
          const g = watchQueue.shift();
          if (g) await readGuild(conn, g);
        }
      } catch {
        /* a server we just left, or Discord closing: the next one */
      }
      if (ipc === conn && watchTimer) watchTimer = setTimeout(step, watchStep);
    };
    watchTimer = setTimeout(step, 0);
  }

  async function newRound(conn: DiscordIpc) {
    const res = await conn.request<{ guilds?: RpcGuild[] }>("GET_GUILDS");
    watchQueue = (res?.guilds ?? []).filter((g) => isSnowflake(g.id));
    watchStep = Math.max(WATCH_STEP_MIN_MS, Math.min(WATCH_STEP_MAX_MS, WATCH_ROUND_MS / Math.max(1, watchQueue.length)));
    if (watch.keepOnly(new Set(watchQueue.map((g) => g.id!)), friendIds()).length) ctx.broadcast("friends", friendList());
  }

  /** Reads who is in the voice channels of one server, and tells what is new. */
  async function readGuild(conn: DiscordIpc, g: RpcGuild) {
    const guildId = g.id!;
    const guildIcon = guildIconPath(guildId, g.icon_url);
    const res = await conn.request<{ channels?: { id: string; name: string; type: number }[] }>("GET_CHANNELS", { guild_id: guildId });
    const rooms: Room[] = await Promise.all(
      (res?.channels ?? [])
        .filter((c) => c.type === GUILD_VOICE || c.type === GUILD_STAGE)
        .map(async (c) => {
          const spot = { channelId: c.id, channel: c.name, guildId, guild: g.name, guildIcon };
          try {
            const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: c.id });
            return { spot, people: (ch?.voice_states ?? []).map(seenPerson).filter((p) => p !== undefined) };
          } catch {
            return { spot };
          }
        }),
    );
    if (ipc !== conn) return;
    const { alerts, changed } = watch.update(guildId, rooms, {
      friends: friendIds(),
      channels: alertChannels(),
      selfId: state.user?.id,
      myChannel: channel?.id,
    });
    if (changed.length) {
      refreshFriends(changed);
      ctx.broadcast("friends", friendList());
    }
    for (const { kind, person, spot } of alerts) {
      const n: DiscordNotification = {
        id: `voice-${person.id}-${Date.now()}`,
        kind: "voice",
        channelId: spot.channelId,
        title: person.name,
        body: "",
        icon: person.avatar,
        timestamp: Date.now(),
        direct: false,
        voice: { ...spot, userId: person.id, friend: kind === "friend" },
      };
      ctx.broadcast("voice-alert", n);
    }
  }

  function seenPerson(vs: RpcVoiceState): SeenPerson | undefined {
    const u = vs.user;
    if (!u?.id || u.bot) return undefined;
    const names = [vs.nick, u.global_name, u.username].filter((x): x is string => !!x);
    return { id: u.id, name: displayName(u), avatar: avatarPath(u.id, u.avatar), names };
  }

  /** Friends seen with a new name or picture. */
  function refreshFriends(ids: string[]) {
    let any = false;
    places.friends = places.friends.map((f) => {
      const p = ids.includes(f.id) ? watch.person(f.id) : undefined;
      if (!p || (p.name === f.name && (!p.avatar || p.avatar === f.avatar))) return f;
      any = true;
      return { id: f.id, name: p.name.slice(0, 80), avatar: p.avatar ?? f.avatar };
    });
    if (any) void writePlaces();
  }

  /** People we met: in the call, in our conversations, in the favorite and recent channels. */
  function knownPeople(): SeenPerson[] {
    const out = new Map<string, SeenPerson>();
    const add = (p: { id: string; name: string; avatar?: string; names?: string[] } | undefined) => {
      if (p && p.id !== state.user?.id && !out.has(p.id)) out.set(p.id, { ...p, names: p.names ?? [p.name] });
    };
    for (const vs of voiceStates.values()) add(seenPerson(vs));
    for (const d of places.dms) {
      d.members?.forEach(add);
      // A 1:1 conversation known only by its notifications: its picture tells whose it is.
      const id = d.group ? undefined : /\/avatars\/(\d+)\//.exec(d.icon ?? "")?.[1];
      if (isSnowflake(id)) add({ id, name: d.name, avatar: d.icon });
    }
    for (const p of [...places.favorites, ...places.recents]) watch.inChannel(p.id).forEach(add);
    return [...out.values()];
  }

  /** Reads every server at once (a search, or the first friend picked). */
  function scanAll(): Promise<void> {
    if (Date.now() - scannedAt < SCAN_FRESH_MS) return Promise.resolve();
    return (scanning ??= (async () => {
      const conn = readyConnection();
      const res = await conn.request<{ guilds?: RpcGuild[] }>("GET_GUILDS");
      for (const g of res?.guilds ?? []) {
        if (ipc !== conn) return;
        if (isSnowflake(g.id)) await readGuild(conn, g).catch(() => {});
      }
      scannedAt = watchedAt = Date.now();
    })().finally(() => (scanning = undefined)));
  }

  async function listPeople(payload: unknown): Promise<DiscordFriend[]> {
    const raw = (payload as DiscordPeoplePayload | undefined)?.query;
    const query = typeof raw === "string" ? raw.trim().slice(0, 40) : "";
    await scanAll();
    const known = knownPeople();
    const list = query ? new Map([...watch.everyone().map((x) => x.person), ...known].map((p) => [p.id, p])) : undefined;
    const found = list
      ? [...list.values()]
          .filter((p) => p.id !== state.user?.id)
          .map((p) => ({ p, r: matchRank(p.names, query) + (known.some((k) => k.id === p.id) ? 0.5 : 0) }))
          .filter((x) => x.r >= 1)
          .sort((a, b) => b.r - a.r || a.p.name.localeCompare(b.p.name))
          .map((x) => x.p)
      : known;
    return found.slice(0, MAX_PEOPLE).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, voice: watch.where(p.id) }));
  }

  async function setFriend(payload: unknown) {
    const p = (payload ?? {}) as DiscordFriendPayload;
    if (!isSnowflake(p.userId) || p.userId === state.user?.id) throw new ModuleError(tr("invalid person", "personne invalide"));
    const has = places.friends.some((f) => f.id === p.userId);
    const value = typeof p.value === "boolean" ? p.value : !has;
    if (value === has) return null;
    if (value) {
      if (places.friends.length >= MAX_FRIENDS) throw new ModuleError(tr("too many favorite friends", "trop d'amis favoris"));
      // Only someone the hub saw: the widget never gives the name or the picture.
      const who = watch.person(p.userId) ?? knownPeople().find((k) => k.id === p.userId);
      if (!who) throw new ModuleError(tr("person not found", "personne introuvable"));
      places.friends = [...places.friends, { id: who.id, name: who.name.slice(0, 80), avatar: who.avatar }];
    } else {
      places.friends = places.friends.filter((f) => f.id !== p.userId);
    }
    await writePlaces();
    ctx.broadcast("friends", friendList());
    startWatch();
    return null;
  }

  async function setChannelAlert(payload: unknown) {
    const p = (payload ?? {}) as DiscordFavoritePayload;
    if (!isSnowflake(p.channelId) || !places.favorites.some((f) => f.id === p.channelId)) throw new ModuleError(tr("invalid channel", "salon invalide"));
    const on = typeof p.value === "boolean" ? p.value : places.quietChannels.includes(p.channelId);
    const others = places.quietChannels.filter((id) => id !== p.channelId);
    places.quietChannels = on ? others : [...others, p.channelId];
    await writePlaces();
    scheduleBroadcast();
    startWatch();
    return null;
  }

  /** Stops the banner on the Edge, and declines in Discord too (its "decline" key is Esc). */
  async function declineCall() {
    const ringing = !!state.ringing;
    stopRinging();
    if (!ringing) return null;
    try {
      await keyboard.decline();
    } catch (err) {
      ctx.log.warn(`cannot decline the call in Discord: ${(err as Error).message}`);
      throw new ModuleError(tr("Hidden here, but Discord still rings: ", "Masqué ici, mais Discord sonne encore : ") + (err as Error).message);
    }
    return null;
  }

  async function getGuild(conn: DiscordIpc, guildId: string): Promise<{ name?: string; icon?: string }> {
    try {
      const g = await conn.request<RpcGuild>("GET_GUILD", { guild_id: guildId });
      return { name: g?.name, icon: guildIconPath(guildId, g?.icon_url) };
    } catch {
      return {};
    }
  }

  /** Stops following the voice channel we were in (unless it is `keep`). */
  function leaveVoiceEvents(conn: DiscordIpc, keep?: string) {
    const old = subscribedChannel;
    if (!old || old === keep) return;
    subscribedChannel = undefined;
    for (const evt of VOICE_EVENTS) conn.unsubscribe(evt, { channel_id: old }).catch(() => {});
  }

  async function showChannel(conn: DiscordIpc, ch: RpcChannel | null) {
    const seq = ++channelSeq;
    leaveVoiceEvents(conn, ch?.id);
    voiceStates.clear();
    speaking.clear();
    if (channel?.id !== ch?.id) {
      // A profile is for the call it was put on in.
      volumeDone.clear();
      state = { ...state, volumeProfile: undefined };
    }
    // Keep the join time when only the channel's details are refreshed.
    const since = channel && ch && channel.id === ch.id ? channel.since : Date.now();
    for (const vs of ch?.voice_states ?? []) if (vs.user?.id) voiceStates.set(vs.user.id, vs);
    const direct = !!ch && (ch.type === DM || ch.type === GROUP_DM);
    const group = ch?.type === GROUP_DM;
    // DM calls have no name: a group is named after its members ("Lix, OcR"), a 1:1 DM after the other person.
    const peer = direct ? [...voiceStates.values()].find((vs) => vs.user && vs.user.id !== state.user?.id) : undefined;
    const roster = direct ? membersOf(ch!, places.dms.find((d) => d.id === ch!.id)?.members, state.user?.id) : undefined;
    const members = group && roster ? groupName(roster, state.user?.id) : undefined;
    const name =
      ch?.name ||
      (direct
        ? (members ?? places.dms.find((d) => d.id === ch!.id)?.name) || (peer?.user && displayName(peer.user, peer.nick)) || tr("Private call", "Appel privé")
        : tr("Voice channel", "Salon vocal"));
    channel = ch ? { id: ch.id, name, guildId: ch.guild_id ?? undefined, since } : null;
    if (ch && state.ringing?.channelId === ch.id) stopRinging(); // answered (here or in Discord)
    scheduleBroadcast();

    if (ch && subscribedChannel !== ch.id) {
      subscribedChannel = ch.id;
      // All sent at once: one still to send when we change channel would follow the old one for good
      // (voice states do not say their channel: its people would show up in the new one).
      await Promise.all(VOICE_EVENTS.map((evt) => conn.subscribe(evt, { channel_id: ch.id })));
      if (seq !== channelSeq) return; // another channel meanwhile
    }
    // The chat is a bonus: never let it break the voice part.
    updateChat(conn, ch).catch((err: Error) => ctx.log.warn(`chat update failed: ${err.message}`));

    if (ch && direct) {
      // A DM call: remember the conversation.
      rememberDm({
        id: ch.id,
        name: ch.name || members || (peer?.user ? displayName(peer.user, peer.nick) : undefined),
        icon: !group && peer?.user ? avatarPath(peer.user.id, peer.user.avatar) : undefined,
        lastAt: Date.now(),
        group,
        members: roster,
      });
    }

    if (ch?.guild_id) {
      rememberGuild(ch.guild_id);
      const guildId = ch.guild_id;
      const g = await getGuild(conn, guildId);
      if (seq !== channelSeq || !channel) return;
      channel.guild = g.name;
      channel.guildIcon = g.icon;
      if (chat?.kind === "voice" && chat.id === ch.id) chat = { ...chat, guild: g.name };
      scheduleBroadcast();
      places.recents = pushRecent(places.recents, { id: ch.id, name: channel.name, guildId, guild: g.name, guildIcon: g.icon });
      await savePlaces();
    }
  }

  async function selectChannel(conn: DiscordIpc, channelId: string | null | undefined) {
    if (!channelId) return showChannel(conn, null);
    const seq = ++channelSeq;
    // Before asking for the new channel, so nothing about the old one can come after the answer.
    leaveVoiceEvents(conn, channelId);
    const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: channelId });
    if (seq === channelSeq && ipc === conn) await showChannel(conn, ch);
  }

  // --- chat ------------------------------------------------------------------

  function findMessage(id: string) {
    return messages.find((m) => m.id === id);
  }

  function addMessage(raw: RpcMessage) {
    let missing = false;
    const parsed = toMessage(raw, media, findMessage, state.user?.id, (id) => {
      const name = channelNames.get(id);
      missing ||= !name;
      return name;
    });
    if (!parsed) return undefined;
    if (missing) unnamed.set(parsed.message.id, raw);
    else unnamed.delete(parsed.message.id);
    const { message, links } = parsed;
    messageLinks.set(message.id, links);
    const i = messages.findIndex((m) => m.id === message.id);
    if (i >= 0) messages[i] = message;
    else {
      messages.push(message);
      while (messages.length > MAX_MESSAGES) messageLinks.delete(messages.shift()!.id);
    }
    return message;
  }

  /** Learns the channel names of the chat's server, then puts them in the messages that name one. */
  async function nameChannels(conn: DiscordIpc, guildId: string | undefined) {
    if (!guildId || namedGuilds.has(guildId)) return;
    namedGuilds.add(guildId);
    try {
      const res = await conn.request<{ channels?: { id: string; name: string }[] }>("GET_CHANNELS", { guild_id: guildId });
      for (const c of res?.channels ?? []) if (c.id && c.name) channelNames.set(c.id, c.name);
    } catch {
      namedGuilds.delete(guildId); // next time
      return;
    }
    if (ipc !== conn) return;
    for (const raw of [...unnamed.values()]) {
      if (!raw.id || !findMessage(raw.id)) continue;
      const msg = addMessage(raw);
      if (msg && !unnamed.has(msg.id)) ctx.broadcast("message", msg);
    }
  }

  /** Points the chat at the pinned text channel, else at the current voice channel. */
  async function updateChat(conn: DiscordIpc, voiceCh?: RpcChannel | null) {
    const pinned = places.chat;
    const target: DiscordChatChannel | null = pinned
      ? { id: pinned.id, name: pinned.name, guild: pinned.guild, kind: pinned.guildId ? "text" : "dm" }
      : channel
        ? { id: channel.id, name: channel.name, guild: channel.guild, kind: "voice" }
        : null;

    if (target && chat?.id === target.id && chatSubscribed === target.id) {
      chat = target; // same channel: only names may have changed
      scheduleBroadcast();
      return;
    }
    const seq = ++chatSeq;
    if (chatSubscribed) {
      const old = chatSubscribed;
      chatSubscribed = undefined;
      for (const evt of MESSAGE_EVENTS) conn.unsubscribe(evt, { channel_id: old }).catch(() => {});
    }
    chat = target && { ...target, loading: true };
    messages = [];
    messageLinks.clear();
    unnamed.clear();
    scheduleBroadcast();
    // The previous chat's messages leave the Edge now, not once the new ones are there.
    ctx.broadcast("messages", messages);
    if (!target) return;
    void nameChannels(conn, pinned ? pinned.guildId : channel?.guildId);
    try {
      const raw = voiceCh?.id === target.id ? voiceCh.messages : (await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: target.id })).messages;
      if (seq !== chatSeq) return;
      const sorted = [...(raw ?? [])].sort((a, b) => Date.parse(a.timestamp ?? "") - Date.parse(b.timestamp ?? ""));
      for (const m of sorted) addMessage(m);
      chatSubscribed = target.id;
      await Promise.all(MESSAGE_EVENTS.map((evt) => conn.subscribe(evt, { channel_id: target.id })));
    } catch (err) {
      ctx.log.warn(`cannot read chat of ${target.kind} channel: ${(err as Error).message}`);
      if (seq === chatSeq) chatSubscribed = undefined; // opening it again tries again
    }
    if (seq !== chatSeq) return;
    if (chat) chat = { ...chat, loading: undefined };
    scheduleBroadcast();
    ctx.broadcast("messages", messages);
  }

  function onMessage(evt: string, data: Record<string, unknown>) {
    if (!chat || data.channel_id !== chat.id) return;
    const raw = (data.message ?? {}) as RpcMessage;
    if (evt === "MESSAGE_DELETE") {
      if (typeof raw.id !== "string") return;
      messages = messages.filter((m) => m.id !== raw.id);
      messageLinks.delete(raw.id);
      ctx.broadcast("message-deleted", { id: raw.id });
      return;
    }
    // Discord also tells edits, pins and reactions of messages older than the ones we loaded: not new messages.
    if (evt === "MESSAGE_UPDATE" && !(typeof raw.id === "string" && findMessage(raw.id))) return;
    const msg = addMessage(raw);
    if (!msg) return;
    ctx.broadcast("message", msg);
    if (chat.kind === "dm" && evt === "MESSAGE_CREATE") {
      // Answering reads it; a message received is counted by its notification, and cleared by "seen".
      rememberDm({ id: chat.id, name: chat.name, lastAt: msg.timestamp, preview: messagePreview(msg), unread: msg.authorId === state.user?.id ? 0 : undefined });
    }
  }

  function onDispatch(conn: DiscordIpc, evt: string, data: unknown) {
    if (ipc !== conn) return;
    const d = (data ?? {}) as Record<string, unknown>;
    switch (evt) {
      case "VOICE_SETTINGS_UPDATE":
        applyVoiceSettings(d as RpcVoiceSettings);
        return;
      case "VOICE_CHANNEL_SELECT":
        selectChannel(conn, d.channel_id as string | null).catch((err) => ctx.log.warn(`channel update failed: ${err.message}`));
        return;
      case "MESSAGE_CREATE":
      case "MESSAGE_UPDATE":
      case "MESSAGE_DELETE":
        onMessage(evt, d);
        return;
      case "NOTIFICATION_CREATE":
        onNotification(d);
        return;
      case "VIDEO_STATE_UPDATE":
        set({ video: !!d.active });
        return;
      case "SCREENSHARE_STATE_UPDATE":
        set({ screenshare: !!d.active });
        return;
      case "VOICE_STATE_CREATE":
      case "VOICE_STATE_UPDATE": {
        const vs = data as RpcVoiceState;
        if (channel && vs.user?.id) {
          voiceStates.set(vs.user.id, vs);
          applyProfileTo(conn, vs.user.id).catch(() => {}); // logged
        }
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

  // --- actions -------------------------------------------------------------

  function readyConnection(): DiscordIpc {
    if (!ipc) throw new ModuleError(tr("Discord is not running", "Discord n'est pas lancé"));
    if (state.status !== "ready") throw new ModuleError(tr("Discord is not authorized", "Discord n'est pas autorisé"));
    return ipc;
  }

  async function setVoice(key: "mute" | "deaf", payload: unknown) {
    const conn = readyConnection();
    const v = (payload as DiscordTogglePayload | undefined)?.value;
    const value = typeof v === "boolean" ? v : !state[key];
    applyVoiceSettings(await conn.request<RpcVoiceSettings>("SET_VOICE_SETTINGS", { [key]: value }));
    return null;
  }

  async function setAudio(payload: unknown) {
    const conn = readyConnection();
    const p = (payload ?? {}) as DiscordAudioPayload;
    const args: Record<string, unknown> = {};
    const input = clamp(p.inputVolume, 0, 100);
    const output = clamp(p.outputVolume, 0, 200);
    if (input !== undefined) args.input = { volume: input };
    if (output !== undefined) args.output = { volume: output };
    if (p.mode === "voice" || p.mode === "ptt") args.mode = { type: p.mode === "ptt" ? "PUSH_TO_TALK" : "VOICE_ACTIVITY" };
    // Devices: only ids Discord itself listed.
    if (typeof p.inputDevice === "string") {
      if (!state.inputDevices.some((d) => d.id === p.inputDevice)) throw new ModuleError(tr("unknown microphone", "micro inconnu"));
      args.input = { ...(args.input as object), device_id: p.inputDevice };
    }
    if (typeof p.outputDevice === "string") {
      if (!state.outputDevices.some((d) => d.id === p.outputDevice)) throw new ModuleError(tr("unknown audio output", "sortie audio inconnue"));
      args.output = { ...(args.output as object), device_id: p.outputDevice };
    }
    if (typeof p.noiseSuppression === "boolean") args.noise_suppression = p.noiseSuppression;
    if (typeof p.echoCancellation === "boolean") args.echo_cancellation = p.echoCancellation;
    if (typeof p.autoGain === "boolean") args.automatic_gain_control = p.autoGain;
    if (!Object.keys(args).length) throw new ModuleError(tr("nothing to change", "rien à changer"));
    applyVoiceSettings(await conn.request<RpcVoiceSettings>("SET_VOICE_SETTINGS", args));
    return null;
  }

  async function setUser(payload: unknown) {
    const conn = readyConnection();
    const p = (payload ?? {}) as DiscordUserPayload;
    if (!isSnowflake(p.userId)) throw new ModuleError(tr("invalid user", "utilisateur invalide"));
    volumeDone.add(p.userId);
    await setUserVoice(conn, p);
    return null;
  }

  async function setUserVoice(conn: DiscordIpc, p: DiscordUserPayload) {
    const args: Record<string, unknown> = { user_id: p.userId };
    // The widget speaks the client's percentage; the RPC wants an amplitude.
    const perceptual = clamp(p.volume, 0, 200);
    const amplitude = perceptual === undefined ? undefined : perceptualToAmplitude(perceptual);
    if (amplitude !== undefined) args.volume = amplitude;
    if (typeof p.localMute === "boolean") args.mute = p.localMute;
    const res = await conn.request<{ volume?: number; mute?: boolean }>("SET_USER_VOICE_SETTINGS", args);
    const vs = voiceStates.get(p.userId);
    if (vs) {
      voiceStates.set(p.userId, { ...vs, volume: res?.volume ?? amplitude ?? vs.volume, mute: res?.mute ?? p.localMute ?? vs.mute });
      scheduleBroadcast();
    }
  }

  // --- volume profiles -------------------------------------------------------

  function profile(payload: unknown): DiscordVolumeProfile {
    const p = profiles.find((x) => x.id === (payload as DiscordProfileRef | undefined)?.id);
    if (!p) throw new ModuleError(tr("This profile no longer exists", "Ce profil n'existe plus"));
    return p;
  }

  async function saveProfiles(next: DiscordVolumeProfile[]) {
    profiles = next;
    await writeProfiles();
    ctx.broadcast("volume-profiles-changed", null);
  }

  async function saveProfile(payload: unknown) {
    const p = (payload ?? {}) as DiscordSaveProfilePayload;
    const old = p.id === undefined ? undefined : profile(p);
    const name = cleanProfileName(p.name) ?? old?.name;
    if (!name) throw new ModuleError(tr("Give the profile a name", "Donne un nom au profil"));
    let people = old?.people ?? [];
    if (!old || p.capture) {
      readyConnection();
      const now = peopleOf(snapshot().channel?.users ?? []);
      if (!now.length) throw new ModuleError(tr("Nobody else in the call: join one with the people to save", "Personne d'autre dans l'appel : rejoins-en un avec les personnes à enregistrer"));
      people = mergePeople(people, now);
    }
    if (!old && profiles.length >= MAX_PROFILES) throw new ModuleError(tr(`${MAX_PROFILES} profiles at most`, `${MAX_PROFILES} profils au maximum`));
    const next: DiscordVolumeProfile = { id: old?.id ?? randomUUID(), name, people };
    await saveProfiles(old ? profiles.map((x) => (x.id === next.id ? next : x)) : [...profiles, next]);
    // Saved from the call as it is: it is the one on.
    if (!old || p.capture) {
      for (const x of people) if (voiceStates.has(x.id)) volumeDone.add(x.id);
      set({ volumeProfile: next.id });
    }
    return next;
  }

  /** Sets one person's volume from the profile that is on, once per call. */
  async function applyProfileTo(conn: DiscordIpc, userId: string) {
    const p = state.volumeProfile && !volumeDone.has(userId) ? profiles.find((x) => x.id === state.volumeProfile)?.people.find((x) => x.id === userId) : undefined;
    if (!p) return;
    volumeDone.add(userId);
    try {
      await setUserVoice(conn, { userId, volume: p.volume, localMute: p.localMute });
    } catch (err) {
      ctx.log.warn(`cannot set a profile's volume: ${(err as Error).message}`);
      throw err;
    }
  }

  async function applyProfile(payload: unknown) {
    const conn = readyConnection();
    const p = profile(payload);
    if (!channel) throw new ModuleError(tr("Join a voice channel first", "Rejoins d'abord un salon vocal"));
    volumeDone.clear();
    set({ volumeProfile: p.id });
    const here = p.people.filter((x) => voiceStates.has(x.id));
    const done = await Promise.allSettled(here.map((x) => applyProfileTo(conn, x.id)));
    const failed = done.filter((r) => r.status === "rejected").length;
    if (failed) throw new ModuleError(tr(`Discord refused the volume of ${failed} of ${here.length} people`, `Discord a refusé le volume de ${failed} personne(s) sur ${here.length}`));
    return null;
  }

  async function deleteProfile(payload: unknown) {
    const p = profile(payload);
    if (state.volumeProfile === p.id) set({ volumeProfile: undefined });
    await saveProfiles(profiles.filter((x) => x !== p));
    return null;
  }

  async function listGuilds(): Promise<DiscordGuild[]> {
    const res = await readyConnection().request<{ guilds?: RpcGuild[] }>("GET_GUILDS");
    const recent = [...new Set(places.recents.map((p) => p.guildId))];
    const rank = (id: string) => {
      const i = recent.indexOf(id);
      return i < 0 ? recent.length : i;
    };
    for (const g of res?.guilds ?? []) if (g.id && g.name) guildNames.set(g.id, g.name);
    return (res?.guilds ?? [])
      .filter((g): g is RpcGuild & { id: string } => isSnowflake(g.id))
      .map((g, i) => ({ g: { id: g.id, name: g.name ?? "?", icon: guildIconPath(g.id, g.icon_url) }, i }))
      .sort((a, b) => rank(a.g.id) - rank(b.g.id) || a.i - b.i)
      .map((x) => x.g);
  }

  /** Who is inside a voice channel (one GET_CHANNEL). */
  async function voiceInfo(conn: DiscordIpc, base: Place): Promise<DiscordVoiceChannelInfo & { position: number }> {
    let ch: RpcChannel | undefined;
    try {
      ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: base.id });
    } catch {
      /* deleted or no access: keep the remembered info */
    }
    const states = ch?.voice_states ?? [];
    return {
      id: base.id,
      name: ch?.name ?? base.name,
      guildId: base.guildId,
      guild: base.guild,
      guildIcon: base.guildIcon,
      userLimit: ch?.user_limit ?? 0,
      count: states.length,
      users: [...states]
        // People streaming first: their faces are the ones worth seeing.
        .sort((a, b) => Number(!!b.voice_state?.self_stream) - Number(!!a.voice_state?.self_stream))
        .slice(0, PREVIEW_USERS)
        .filter((vs) => vs.user?.id)
        .map((vs) => ({
          id: vs.user!.id,
          name: displayName(vs.user!, vs.nick),
          avatar: avatarPath(vs.user!.id, vs.user!.avatar),
          streaming: !!vs.voice_state?.self_stream,
        })),
      position: ch?.position ?? 0,
    };
  }

  const stripPosition = ({ position: _p, ...info }: DiscordVoiceChannelInfo & { position: number }): DiscordVoiceChannelInfo => info;

  async function listChannels(payload: unknown): Promise<DiscordGuildChannels> {
    const conn = readyConnection();
    const guildId = (payload as DiscordChannelsPayload | undefined)?.guildId;
    if (!isSnowflake(guildId)) throw new ModuleError(tr("invalid server", "serveur invalide"));
    const [res, g] = await Promise.all([
      conn.request<{ channels?: { id: string; name: string; type: number }[] }>("GET_CHANNELS", { guild_id: guildId }),
      getGuild(conn, guildId),
    ]);
    const all = res?.channels ?? [];
    for (const c of all) channelNames.set(c.id, c.name);
    const voice = await Promise.all(
      all
        .filter((c) => c.type === GUILD_VOICE)
        .map((c) => voiceInfo(conn, { id: c.id, name: c.name, guildId, guild: g.name, guildIcon: g.icon })),
    );
    return {
      voice: voice.sort((a, b) => a.position - b.position).map(stripPosition),
      text: all.filter((c) => c.type === GUILD_TEXT || c.type === GUILD_ANNOUNCEMENT).map((c) => ({ id: c.id, name: c.name })),
    };
  }

  async function listPlaces(): Promise<DiscordPlaces> {
    const conn = readyConnection();
    const unique = new Map<string, Place>();
    for (const p of [...places.favorites, ...places.recents]) unique.set(p.id, p);
    const infos = new Map((await Promise.all([...unique.values()].map((p) => voiceInfo(conn, p)))).map((i) => [i.id, stripPosition(i)]));
    return {
      favorites: places.favorites.map((p) => infos.get(p.id)!),
      recents: places.recents.map((p) => infos.get(p.id)!),
    };
  }

  /** Builds a Place for any channel id (name and server looked up in Discord). */
  async function placeFor(conn: DiscordIpc, channelId: string): Promise<Place & { type?: number }> {
    const known = [...places.favorites, ...places.recents].find((p) => p.id === channelId);
    if (known) return known;
    const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: channelId });
    if (!isSnowflake(ch?.guild_id)) throw new ModuleError(tr("channel not found", "salon introuvable"));
    const g = await getGuild(conn, ch.guild_id);
    return { id: ch.id, name: ch.name ?? tr("channel", "salon"), guildId: ch.guild_id, guild: g.name, guildIcon: g.icon, type: ch.type };
  }

  async function setFavorite(payload: unknown) {
    const conn = readyConnection();
    const p = (payload ?? {}) as DiscordFavoritePayload;
    if (!isSnowflake(p.channelId)) throw new ModuleError(tr("invalid channel", "salon invalide"));
    const isFav = places.favorites.some((f) => f.id === p.channelId);
    const value = typeof p.value === "boolean" ? p.value : !isFav;
    if (value === isFav) return null;
    if (value) {
      const { type: _type, ...place } = await placeFor(conn, p.channelId);
      places.favorites = [...places.favorites, place];
    } else {
      places.favorites = places.favorites.filter((f) => f.id !== p.channelId);
      places.quietChannels = places.quietChannels.filter((id) => id !== p.channelId);
    }
    await savePlaces();
    startWatch();
    return null;
  }

  async function setChat(payload: unknown) {
    const conn = readyConnection();
    const p = payload as DiscordChatPayload | undefined;
    const id = p?.channelId;
    if (id === null) {
      places.chat = null;
    } else {
      if (!isSnowflake(id)) throw new ModuleError(tr("invalid channel", "salon invalide"));
      const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: id });
      if (ch?.type === DM || ch?.type === GROUP_DM) {
        // Direct messages: no server; Discord gives no name for 1:1 DMs: use the other person's.
        const parsed = (ch.messages ?? [])
          .map((m) => toMessage(m, media, undefined, state.user?.id)?.message)
          .filter((m): m is DiscordMessage => m !== undefined && !m.system);
        parsed.sort((a, b) => a.timestamp - b.timestamp);
        const peer = dmPeer(parsed, state.user?.id);
        const known = places.dms.find((d) => d.id === id);
        const group = ch.type === GROUP_DM;
        // An unnamed group is always named after its members (a name given by the widget may be stale).
        const roster = membersOf(ch, known?.members, state.user?.id);
        const members = group && !ch.name ? groupName(roster, state.user?.id) : undefined;
        const given = typeof p?.name === "string" ? p.name.trim().slice(0, 80) : "";
        const name = ch.name || members || given || known?.name || peer?.name || tr("Direct message", "Message privé");
        places.chat = { id, name, guildId: "" };
        const last = parsed[parsed.length - 1];
        rememberDm({
          id,
          name,
          icon: group ? undefined : peer?.icon,
          lastAt: last?.timestamp ?? Date.now(),
          preview: last ? (group ? `${last.author} : ${messagePreview(last)}` : messagePreview(last)) : undefined,
          unread: 0,
          group,
          members: roster,
        });
      } else {
        const { type, ...place } = await placeFor(conn, id);
        if (type !== undefined && type !== GUILD_TEXT && type !== GUILD_ANNOUNCEMENT) throw new ModuleError(tr("not a text channel", "ce n'est pas un salon textuel"));
        places.chat = place;
        rememberGuild(place.guildId);
      }
    }
    await savePlaces();
    await updateChat(conn);
    return null;
  }

  async function moveFavorite(payload: unknown) {
    const p = (payload ?? {}) as DiscordMoveFavoritePayload;
    if (!isSnowflake(p.channelId) || !Number.isInteger(p.offset)) throw new ModuleError(tr("invalid move", "déplacement invalide"));
    const next = moveById(places.favorites, p.channelId, p.offset);
    if (next === places.favorites) return null;
    places.favorites = next;
    await savePlaces();
    return null;
  }

  async function pinGuild(payload: unknown) {
    const p = (payload ?? {}) as DiscordPinGuildPayload;
    if (!isSnowflake(p.guildId)) throw new ModuleError(tr("invalid server", "serveur invalide"));
    const pinned = places.pinnedGuilds.includes(p.guildId);
    const value = typeof p.value === "boolean" ? p.value : !pinned;
    if (value === pinned) return null;
    if (value && places.pinnedGuilds.length >= MAX_PINNED_GUILDS) throw new ModuleError(tr("too many pinned servers", "trop de serveurs épinglés"));
    places.pinnedGuilds = value ? [...places.pinnedGuilds, p.guildId] : places.pinnedGuilds.filter((g) => g !== p.guildId);
    await savePlaces();
    return null;
  }

  function listDms(): DiscordDm[] {
    return places.dms.map(({ members: _m, ...d }) => ({ ...d }));
  }

  /**
   * Updates who is in a DM from its channel (without moving it in the list). An unnamed group is
   * renamed after its members, like Discord does.
   */
  function noteMembers(ch: RpcChannel) {
    const d = places.dms.find((x) => x.id === ch.id);
    if (!d) return;
    const members = membersOf(ch, d.members, state.user?.id);
    const name = ch.type === GROUP_DM && !ch.name ? (groupName(members) ?? d.name) : d.name;
    if (name === d.name && JSON.stringify(members) === JSON.stringify(d.members ?? [])) return;
    places.dms = places.dms.map((x) => (x.id === ch.id ? { ...x, name, members } : x));
    if (name !== d.name) {
      if (places.chat?.id === ch.id) places.chat = { ...places.chat, name };
      if (chat?.id === ch.id) chat = { ...chat, name };
      ctx.broadcast("dms-changed", null);
      scheduleBroadcast();
    }
    void writePlaces();
  }

  const miniUser = (vs: RpcVoiceState): DiscordMiniUser | undefined =>
    vs.user?.id ? { id: vs.user.id, name: displayName(vs.user, vs.nick), avatar: avatarPath(vs.user.id, vs.user.avatar) } : undefined;

  /** Who is in the call of each recent DM / group (Discord has no event for calls we are not in). */
  async function dmCalls(): Promise<Record<string, DiscordMiniUser[]>> {
    const conn = readyConnection();
    const out: Record<string, DiscordMiniUser[]> = {};
    await Promise.all(
      places.dms.slice(0, DM_CALLS_MAX).map(async (d) => {
        try {
          const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: d.id }, { timeoutMs: 8000 });
          noteMembers(ch);
          const users = (ch.voice_states ?? []).map(miniUser).filter((u) => u !== undefined);
          if (users.length) out[d.id] = users;
        } catch {
          /* deleted or left: skip */
        }
      }),
    );
    return out;
  }

  /** Members of a DM / group: everyone seen so far, the people in its call first. */
  async function dmInfo(payload: unknown): Promise<DiscordDmInfo> {
    const conn = readyConnection();
    const id = (payload as DiscordChannelRef | undefined)?.channelId;
    if (!isSnowflake(id)) throw new ModuleError(tr("invalid conversation", "conversation invalide"));
    const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: id }, { timeoutMs: 10_000 });
    if (ch.type !== DM && ch.type !== GROUP_DM) throw new ModuleError(tr("not a private conversation", "ce n'est pas une conversation privée"));
    noteMembers(ch);
    const known = places.dms.find((d) => d.id === id);
    const inCall = (ch.voice_states ?? []).map(miniUser).filter((u) => u !== undefined);
    const self = state.user?.id;
    const members: DiscordDmMember[] = [
      ...inCall.map((u) => ({ ...u, inCall: true, self: u.id === self || undefined })),
      ...(known?.members ?? membersOf(ch, undefined, self))
        .filter((m) => !inCall.some((u) => u.id === m.id))
        .map((m) => ({ ...m, inCall: false })),
    ];
    return { id, name: known?.name ?? ch.name ?? tr("Direct message", "Message privé"), group: ch.type === GROUP_DM, members, inCall: inCall.length };
  }

  function forgetDm(payload: unknown) {
    const id = (payload as DiscordChannelRef | undefined)?.channelId;
    if (!isSnowflake(id)) throw new ModuleError(tr("invalid conversation", "conversation invalide"));
    places.dms = places.dms.filter((d) => d.id !== id);
    ctx.broadcast("dms-changed", null);
    void writePlaces();
    return null;
  }

  async function selectVoice(channelId: string | null) {
    // force: switch even when already in another channel (the user tapped it on purpose).
    await readyConnection().request("SELECT_VOICE_CHANNEL", { channel_id: channelId, force: true }, { timeoutMs: 15_000 });
    return null;
  }

  function openLink(payload: unknown) {
    const p = (payload ?? {}) as DiscordOpenLinkPayload;
    // Only a link that really is in that message, and only http(s): the widget never picks what runs.
    if (typeof p.messageId !== "string" || typeof p.url !== "string" || !messageLinks.get(p.messageId)?.has(p.url)) {
      throw new ModuleError(tr("unknown link", "lien inconnu"));
    }
    if (!/^https?:\/\//i.test(p.url)) throw new ModuleError(tr("unsupported link", "lien non pris en charge"));
    spawn("rundll32.exe", ["url.dll,FileProtocolHandler", p.url], { detached: true, stdio: "ignore" }).unref();
    return null;
  }

  function needScope(scope: string, what: string) {
    if (!tokens?.scopes.includes(scope)) throw new ModuleError(tr(`${what}: first authorize the new features in the Discord tab`, `${what} : autorise d'abord les nouvelles fonctions dans l'onglet Discord`));
  }

  async function toggle(cmd: "TOGGLE_VIDEO" | "TOGGLE_SCREENSHARE") {
    const conn = readyConnection();
    needScope(cmd === "TOGGLE_VIDEO" ? "rpc.video.write" : "rpc.screenshare.write", cmd === "TOGGLE_VIDEO" ? tr("Camera", "Caméra") : tr("Screen share", "Partage d'écran"));
    if (!channel) throw new ModuleError(tr("Join a voice channel first", "Rejoins d'abord un salon vocal"));
    const starting = cmd === "TOGGLE_VIDEO" ? !state.video : !state.screenshare;
    await conn.request(cmd, {}, { timeoutMs: 15_000 });
    // Discord shows a camera preview / the screen picker: put its window in front.
    if (starting) keyboard.focus().catch((err: Error) => ctx.log.warn(`cannot show Discord: ${err.message}`));
    return null;
  }

  /** Opens a discord:// link in the Discord we are connected to (only links we build ourselves). */
  async function openDiscordLink(url: string) {
    if (!/^discord:\/\/-\/channels\/\d{15,25}\/\d{15,25}$/.test(url)) throw new ModuleError(tr("invalid link", "lien invalide"));
    try {
      return await keyboard.open(url);
    } catch (err) {
      ctx.log.warn(`cannot open the link in the connected Discord, left to Windows: ${(err as Error).message}`);
    }
    spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore" }).unref();
  }

  async function listSounds(): Promise<DiscordSound[]> {
    const conn = readyConnection();
    if (!guildNames.size) await listGuilds().catch(() => []);
    const raw = await conn.request<unknown[]>("GET_SOUNDBOARD_SOUNDS", {}, { timeoutMs: 15_000 });
    const sounds = (Array.isArray(raw) ? raw : []).map((s) => toSound(s, guildNames)).filter((s) => s !== undefined);
    // Sounds of the current server first, then Discord's defaults, then the rest.
    const rank = (s: DiscordSound) => (s.guildId === channel?.guildId ? 0 : s.guildId === "DEFAULT" ? 1 : 2);
    return sounds.sort((a, b) => rank(a) - rank(b) || (a.guild ?? "").localeCompare(b.guild ?? "") || a.name.localeCompare(b.name));
  }

  async function playSound(payload: unknown) {
    const conn = readyConnection();
    const p = (payload ?? {}) as DiscordPlaySoundPayload;
    if (typeof p.soundId !== "string" || !/^\d{1,25}$/.test(p.soundId) || typeof p.guildId !== "string" || !/^(\d{1,25}|DEFAULT)$/.test(p.guildId)) {
      throw new ModuleError(tr("invalid sound", "son invalide"));
    }
    if (!channel) throw new ModuleError(tr("Join a voice channel first", "Rejoins d'abord un salon vocal"));
    await conn.request("PLAY_SOUNDBOARD_SOUND", { guild_id: p.guildId, sound_id: p.soundId });
    return null;
  }

  async function answer(payload: unknown) {
    const id = (payload as DiscordAnswerPayload | undefined)?.channelId;
    if (!isSnowflake(id)) throw new ModuleError(tr("invalid call", "appel invalide"));
    stopRinging();
    await selectVoice(id);
    return null;
  }

  async function openInDiscord(payload: unknown) {
    const id = (payload as DiscordChannelRef | undefined)?.channelId;
    if (!isSnowflake(id)) throw new ModuleError(tr("invalid channel", "salon invalide"));
    await showChannelInDiscord(readyConnection(), id);
    keyboard.focus().catch((err: Error) => ctx.log.warn(`cannot show Discord: ${err.message}`));
    return null;
  }

  /**
   * Shows a channel in the Discord app. RPC only selects text channels ("channel is not a text
   * channel" for a voice channel and its chat): those are opened with a discord:// link.
   */
  async function showChannelInDiscord(conn: DiscordIpc, id: string) {
    try {
      await conn.request("SELECT_TEXT_CHANNEL", { channel_id: id, timeout: 5 }, { timeoutMs: 10_000 });
      await new Promise((r) => setTimeout(r, 250)); // let Discord switch channel and focus its message box
    } catch (err) {
      if (!/text channel/i.test((err as Error).message)) throw err;
      const ch = await conn.request<RpcChannel>("GET_CHANNEL", { channel_id: id }, { timeoutMs: 10_000 });
      if (!isSnowflake(ch?.guild_id)) throw err;
      await openDiscordLink(`discord://-/channels/${ch.guild_id}/${id}`);
      await new Promise((r) => setTimeout(r, 900));
    }
  }

  let sending = Promise.resolve();
  /** Opens the channel in Discord (RPC), then types the text into the app (keys.ps1). One at a time. */
  function sendMessage(payload: unknown) {
    const conn = readyConnection();
    const p = (payload ?? {}) as DiscordSendPayload;
    if (!isSnowflake(p.channelId)) throw new ModuleError(tr("invalid channel", "salon invalide"));
    const text = cleanOutgoing(p.text);
    if (!text) throw new ModuleError(tr("empty message", "message vide"));
    const job = sending.then(async () => {
      // Note the app in front first: opening the channel brings Discord forward.
      await keyboard.remember().catch(() => {});
      await showChannelInDiscord(conn, p.channelId);
      // Discord stays on the channel the message went to; only the focus goes back.
      await keyboard.send(text);
      ctx.log.info(`message sent to ${p.channelId} (${text.length} chars)`);
    });
    sending = job.catch(() => {});
    return job.then(() => null);
  }

  // --- http ------------------------------------------------------------------

  async function cachedImage(res: import("node:http").ServerResponse, file: string, url: string) {
    let data = await fsp.readFile(file).catch(() => undefined);
    if (!data) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (r.ok) {
          data = Buffer.from(await r.arrayBuffer());
          await fsp.mkdir(imageDir, { recursive: true });
          await fsp.writeFile(file, data);
        }
      } catch (err) {
        ctx.log.warn(`image download failed: ${(err as Error).message}`);
      }
    }
    if (!data) {
      res.writeHead(404);
      res.end();
    } else {
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" });
      res.end(data);
    }
  }

  // --- module --------------------------------------------------------------

  return {
    info: { id: DISCORD_ID, name: "Discord", version: "0.4.0" },

    async start(context) {
      ctx = context;
      configPath = path.join(ctx.dir, "discord.json");
      tokensPath = path.join(ctx.dir, "tokens.json");
      placesPath = path.join(ctx.dir, "channels.json");
      imageDir = path.join(ctx.dir, "images");
      if (!fs.existsSync(configPath)) {
        await fsp.writeFile(configPath, JSON.stringify(defaultDiscordConfig(), null, 2) + "\n", "utf8");
        ctx.log.info(`created ${configPath}`);
      }
      writePlaces = createSaver(
        placesPath,
        () => JSON.stringify(places, null, 2),
        (err) => ctx.log.warn(`cannot write ${placesPath}: ${err.message}`),
      );
      await loadPlaces();
      const profilesPath = path.join(ctx.dir, "volume-profiles.json");
      writeProfiles = createSaver(
        profilesPath,
        () => JSON.stringify(profiles, null, 2),
        (err) => ctx.log.warn(`cannot write ${profilesPath}: ${err.message}`),
      );
      const saved = await fsp.readFile(profilesPath, "utf8").catch(() => undefined);
      if (saved !== undefined) {
        try {
          profiles = parseProfiles(JSON.parse(saved));
        } catch (err) {
          ctx.log.warn(`volume-profiles.json: ${(err as Error).message}; kept as ${profilesPath}.broken`);
          await fsp.rename(profilesPath, `${profilesPath}.broken`).catch(() => {});
        }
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
      clearTimeout(ringTimer);
      clearTimeout(ringCheck);
      clearTimeout(watchTimer);
      keyboard.close();
      disconnect();
    },

    async handle(action, payload) {
      switch (action) {
        case "state":
          return snapshot();
        case "authorize": {
          if (!config) throw new ModuleError(tr("Set up discord.json first", "Configure d'abord discord.json"));
          if (!ipc) throw new ModuleError(tr("Discord is not running", "Discord n'est pas lancé"));
          if (state.status === "authorizing") return null;
          // Already connected: only ask again to grant the newer permissions.
          if (state.status === "ready" && !state.missingScopes) return null;
          const conn = ipc;
          const again = state.status === "ready";
          // Tokens still there while unauthorized: Discord just refused them, ask for new ones.
          const force = again || !!tokens;
          // Resolves when the user answers in Discord: report progress through "state" events.
          login(conn, true, force).catch((err: Error) => {
            if (ipc !== conn) return;
            ctx.log.warn(`authorization failed: ${err.message}`);
            // Only the newer permissions were refused: everything that worked goes on working.
            if (again) return set({ status: "ready", message: undefined });
            const denied = err instanceof RpcError && err.code > 0;
            const wrong = configProblem(err instanceof OAuthError ? err.error : "", err.message);
            set({ status: "unauthorized", message: wrong ? wrong : denied ? tr("Authorization denied in Discord.", "Autorisation refusée dans Discord.") : err.message });
          });
          return null;
        }
        case "mute":
          return setVoice("mute", payload);
        case "deafen":
          return setVoice("deaf", payload);
        case "audio":
          return setAudio(payload);
        case "user":
          return setUser(payload);
        case "volume-profiles":
          return profiles;
        case "save-volume-profile":
          return saveProfile(payload);
        case "apply-volume-profile":
          return applyProfile(payload);
        case "delete-volume-profile":
          return deleteProfile(payload);
        case "leave":
          return selectVoice(null);
        case "join": {
          const channelId = (payload as DiscordJoinPayload | undefined)?.channelId;
          if (!isSnowflake(channelId)) throw new ModuleError(tr("invalid channel", "salon invalide"));
          return selectVoice(channelId);
        }
        case "guilds":
          return listGuilds();
        case "channels":
          return listChannels(payload);
        case "places":
          return listPlaces();
        case "favorite":
          return setFavorite(payload);
        case "move-favorite":
          return moveFavorite(payload);
        case "chat":
          return setChat(payload);
        case "messages":
          return messages;
        case "open-link":
          return openLink(payload);
        case "video":
          return toggle("TOGGLE_VIDEO");
        case "screenshare":
          return toggle("TOGGLE_SCREENSHARE");
        case "sounds":
          return listSounds();
        case "play-sound":
          return playSound(payload);
        case "notifications":
          return notifications;
        case "notifications-read":
          unreadIds.clear();
          set({ unread: 0 });
          return null;
        case "seen":
          return markSeen(payload);
        case "clear-notifications":
          return clearNotifications(payload);
        case "friends":
          return friendList();
        case "friend":
          return setFriend(payload);
        case "people":
          return listPeople(payload);
        case "channel-alert":
          return setChannelAlert(payload);
        case "answer":
          return answer(payload);
        case "ignore-call":
          return declineCall();
        case "open-in-discord":
          return openInDiscord(payload);
        case "send":
          return sendMessage(payload);
        case "pin-guild":
          return pinGuild(payload);
        case "dms":
          return listDms();
        case "forget-dm":
          return forgetDm(payload);
        case "dm-calls":
          return dmCalls();
        case "dm-info":
          return dmInfo(payload);
        default:
          throw new ModuleError(`unknown action "${action}"`);
      }
    },

    async http(subPath, _req, res) {
      const img = IMAGE_ROUTE_RE.exec(subPath);
      if (img) {
        const [, kind, id, hash] = img;
        await cachedImage(res, path.join(imageDir, `${kind}-${id}-${hash}.png`), `${CDN}/${kind}/${id}/${hash}.png?size=128`);
        return true;
      }
      const emoji = EMOJI_ROUTE_RE.exec(subPath);
      if (emoji) {
        await cachedImage(res, path.join(imageDir, `emoji-${emoji[1]}.png`), `${CDN}/emojis/${emoji[1]}.png?size=64`);
        return true;
      }
      const m = MEDIA_ROUTE_RE.exec(subPath);
      if (!m) return false;
      const url = media.get(m[1]!);
      if (!url) {
        res.writeHead(404);
        res.end();
        return true;
      }
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        const type = r.headers.get("content-type") ?? "application/octet-stream";
        if (r.status === 404 || r.status === 403) {
          // Expired attachment links are common in old messages: not worth a warning.
          res.writeHead(404);
          res.end();
          return true;
        }
        if (!r.ok || !/^(image|video)\//.test(type)) throw new Error(`HTTP ${r.status} ${type}`);
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=3600" });
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (err) {
        ctx.log.warn(`media proxy failed: ${(err as Error).message}`);
        res.writeHead(502);
        res.end();
      }
      return true;
    },
  };
}
