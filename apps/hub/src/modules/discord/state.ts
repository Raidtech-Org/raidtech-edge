/** Pure helpers for the Discord module (unit-tested, no I/O). */
import { createHash } from "node:crypto";
import {
  DISCORD_ID,
  type DiscordAttachment,
  type DiscordEmbed,
  type DiscordMessage,
  type DiscordNotification,
  type DiscordReaction,
  type DiscordSound,
  type DiscordTextPart,
  type DiscordVoiceUser,
} from "@raidtech/protocol";
import { getLang, tr } from "../../i18n.ts";

export interface DiscordConfig {
  clientId: string;
  clientSecret: string;
  /** Must also be listed in the application's OAuth2 redirects. */
  redirectUri: string;
}

/** Needed for the module to work at all: tokens without them are dropped. */
export const CORE_SCOPES = ["rpc", "rpc.voice.read", "rpc.voice.write", "messages.read"];
/**
 * Everything we ask for. Tokens missing only the extras keep working; the widget offers to
 * authorize again to unlock camera, screen share and notifications.
 */
export const SCOPES = [
  ...CORE_SCOPES,
  "rpc.notifications.read",
  "rpc.video.read",
  "rpc.video.write",
  "rpc.screenshare.read",
  "rpc.screenshare.write",
];

export const hasScopes = (granted: string[], wanted: string[] = SCOPES) => wanted.every((s) => granted.includes(s));

const SNOWFLAKE_RE = /^\d{15,25}$/;
const HASH_RE = /^(a_)?[0-9a-f]{32}$/;
/** /avatars/<userId>/<hash>.png and /icons/<guildId>/<hash>.png */
export const IMAGE_ROUTE_RE = /^\/(avatars|icons)\/(\d{15,25})\/((?:a_)?[0-9a-f]{32})\.png$/;

export const isSnowflake = (v: unknown): v is string => typeof v === "string" && SNOWFLAKE_RE.test(v);

export function clamp(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function defaultDiscordConfig() {
  return {
    _help:
      "Create an application on https://discord.com/developers/applications, copy its Application ID and Client Secret below, " +
      "and add http://localhost in OAuth2 > Redirects. Full guide: docs/DISCORD.md in the Raidtech Edge project.",
    clientId: "",
    clientSecret: "",
    redirectUri: "http://localhost",
  };
}

/** Returns a config only when it is complete; warnings explain what is wrong otherwise. */
export function parseDiscordConfig(raw: unknown): { config?: DiscordConfig; warnings: string[] } {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const clientId = typeof v.clientId === "string" ? v.clientId.trim() : "";
  const clientSecret = typeof v.clientSecret === "string" ? v.clientSecret.trim() : "";
  const redirectUri = typeof v.redirectUri === "string" && v.redirectUri.trim() ? v.redirectUri.trim() : "http://localhost";
  if (!clientId && !clientSecret) return { warnings: [] }; // not set up yet: not an error
  const warnings: string[] = [];
  if (!SNOWFLAKE_RE.test(clientId)) warnings.push(tr("The Client ID must be the long number shown as “Application ID” on the Discord developer page", "Le Client ID doit être le long nombre affiché comme « Application ID » sur la page développeur de Discord"));
  if (!clientSecret) warnings.push(tr("The Client Secret is missing", "Le Client Secret manque"));
  if (warnings.length) return { warnings };
  return { config: { clientId, clientSecret, redirectUri }, warnings };
}

/** What to fix in discord.json when Discord refuses it, in plain words; undefined when it is something else. */
export function configProblem(oauthError: string, message: string): string | undefined {
  const where = tr(" Fix it in “Discord settings…” (right-click the hub's icon).", " Corrige-le dans « Configurer Discord… » (clic droit sur l'icône du hub).");
  if (/redirect/i.test(message)) return tr("Add http://localhost in OAuth2 › Redirects of your Discord application, then try again.", "Ajoute http://localhost dans OAuth2 › Redirects de ton application Discord, puis réessaie.");
  if (oauthError === "invalid_client") return tr("Discord refuses the Client Secret: it is wrong, or was reset.", "Discord refuse le Client Secret : il est faux, ou a été réinitialisé.") + where;
  if (/client.?id/i.test(message)) return tr("Discord does not know this Client ID.", "Discord ne connaît pas ce Client ID.") + where;
  return undefined;
}

export interface StoredTokens {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
  scopes: string[];
}

/** Tokens saved for another application id, or missing a scope we now need, are ignored. */
export function parseTokens(raw: unknown, clientId: string): StoredTokens | undefined {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (v.clientId !== clientId) return undefined;
  if (typeof v.accessToken !== "string" || typeof v.refreshToken !== "string" || typeof v.expiresAt !== "number") return undefined;
  const scopes = Array.isArray(v.scopes) ? v.scopes.filter((s): s is string => typeof s === "string") : [];
  if (!hasScopes(scopes, CORE_SCOPES)) return undefined;
  return { clientId, accessToken: v.accessToken, refreshToken: v.refreshToken, expiresAt: v.expiresAt, scopes };
}

/** Converts an OAuth2 token endpoint response. */
export function tokensFromResponse(clientId: string, body: unknown, now = Date.now()): StoredTokens {
  const v = (body ?? {}) as Record<string, unknown>;
  if (typeof v.access_token !== "string" || typeof v.refresh_token !== "string") {
    throw new Error(`unexpected token response: ${JSON.stringify(v.error_description ?? v.error ?? v).slice(0, 200)}`);
  }
  const expiresIn = typeof v.expires_in === "number" ? v.expires_in : 604800;
  const scopes = typeof v.scope === "string" ? v.scope.split(/\s+/).filter(Boolean) : [...SCOPES];
  return { clientId, accessToken: v.access_token, refreshToken: v.refresh_token, expiresAt: now + expiresIn * 1000, scopes };
}

export function avatarPath(userId: string, hash: unknown): string | undefined {
  if (typeof hash !== "string" || !HASH_RE.test(hash) || !SNOWFLAKE_RE.test(userId)) return undefined;
  return `/m/${DISCORD_ID}/avatars/${userId}/${hash}.png`;
}

/** GET_GUILDS gives a full CDN URL; keep only what our proxy route accepts. */
export function guildIconPath(guildId: string, iconUrl: unknown): string | undefined {
  if (typeof iconUrl !== "string") return undefined;
  const m = /\/icons\/(\d{15,25})\/((?:a_)?[0-9a-f]{32})\./.exec(iconUrl);
  return m && m[1] === guildId ? `/m/${DISCORD_ID}/icons/${m[1]}/${m[2]}.png` : undefined;
}

export interface RpcUser {
  id: string;
  username?: string;
  global_name?: string | null;
  avatar?: string | null;
  bot?: boolean;
}

/** One element of `voice_states` (GET_CHANNEL) or a VOICE_STATE_* payload. */
export interface RpcVoiceState {
  nick?: string | null;
  /** Muted locally by *us*. */
  mute?: boolean;
  /** Our local volume for this user, 0..200. */
  volume?: number;
  user?: RpcUser;
  voice_state?: {
    mute?: boolean;
    deaf?: boolean;
    self_mute?: boolean;
    self_deaf?: boolean;
    suppress?: boolean;
    /** Go Live / camera: sent by recent Discord versions only. */
    self_stream?: boolean;
    self_video?: boolean;
  };
}

export function displayName(user: RpcUser, nick?: string | null): string {
  return nick || user.global_name || user.username || "?";
}

/*
 * Per-user volume: the RPC value is not the percentage the Discord client shows. Measured against
 * the client: RPC 61.3 ↔ 85 % shown, i.e. shown = 100 × ∛(rpc / 100). We convert both ways so the
 * Edge shows (and sets) the number Discord shows.
 */
export function amplitudeToPerceptual(amplitude: number): number {
  if (!Number.isFinite(amplitude) || amplitude <= 0) return 0;
  // Discord truncates (84.9 % shows as 84 %); the epsilon keeps exact values exact (50 → 12.5 → 50).
  return Math.min(200, Math.max(0, Math.floor(100 * Math.cbrt(amplitude / 100) + 1e-6)));
}

export function perceptualToAmplitude(perceptual: number): number {
  if (!Number.isFinite(perceptual) || perceptual <= 0) return 0;
  const p = Math.min(200, perceptual) / 100;
  // Keep decimals: low volumes are tiny values (10 % = 0.1, 1 % = 0.0001).
  return Math.round(100 * p * p * p * 1e6) / 1e6;
}

export function toVoiceUser(vs: RpcVoiceState, speaking: boolean, selfId?: string): DiscordVoiceUser | undefined {
  const user = vs.user;
  if (!user || typeof user.id !== "string") return undefined;
  const s = vs.voice_state ?? {};
  return {
    id: user.id,
    name: displayName(user, vs.nick),
    avatar: avatarPath(user.id, user.avatar),
    speaking,
    mute: !!(s.mute || s.self_mute || s.suppress),
    deaf: !!(s.deaf || s.self_deaf),
    volume: typeof vs.volume === "number" ? amplitudeToPerceptual(vs.volume) : 100,
    localMute: !!vs.mute,
    self: user.id === selfId,
    streaming: !!s.self_stream,
    video: !!s.self_video,
  };
}

// --- messages ---------------------------------------------------------------

export interface RpcAttachment {
  filename?: string;
  size?: number;
  url?: string;
  proxy_url?: string;
  width?: number | null;
  height?: number | null;
  content_type?: string;
}

export interface RpcEmbedMedia {
  url?: string;
  proxy_url?: string;
  width?: number;
  height?: number;
}

export interface RpcEmbed {
  type?: string;
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  provider?: { name?: string };
  author?: { name?: string };
  image?: RpcEmbedMedia;
  thumbnail?: RpcEmbedMedia;
}

export interface RpcMessage {
  id?: string;
  content?: string;
  nick?: string | null;
  author_color?: string | number | null;
  timestamp?: string;
  edited_timestamp?: string | null;
  author?: RpcUser;
  mentions?: RpcUser[];
  attachments?: RpcAttachment[];
  embeds?: RpcEmbed[];
  reactions?: { emoji?: { id?: string | null; name?: string | null }; count?: number; me?: boolean }[];
  message_reference?: { message_id?: string } | null;
  /** Discord message type (0 = default, 19 = reply, others are mostly system messages). */
  type?: number;
  /** Type 3 (call): who joined and when it ended. */
  call?: { participants?: string[]; ended_timestamp?: string | null } | null;
}

/** Message types shown as normal messages (default, reply, slash commands, context menu). */
const NORMAL_TYPES = new Set([0, 19, 20, 23]);

function minutes(ms: number) {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** Text of a system message (calls, joins, pins…), like the Discord client shows it. */
export function systemText(m: RpcMessage, author: string, selfId?: string): { kind: "call" | "join" | "pin" | "boost" | "other"; text: string } | undefined {
  const type = m.type ?? 0;
  if (NORMAL_TYPES.has(type)) return undefined;
  const content = (m.content ?? "").trim();
  switch (type) {
    case 1:
      return { kind: "join", text: (() => {
          const who = m.mentions?.[0] ? displayName(m.mentions[0]) : undefined;
          return tr(`${author} added ${who ?? "someone"} to the group.`, `${author} a ajouté ${who ?? "quelqu'un"} au groupe.`);
        })(),
      };
    case 2: {
      const removed = m.mentions?.[0];
      return removed && removed.id !== m.author?.id
        ? { kind: "other", text: tr(`${author} removed ${displayName(removed)} from the group.`, `${author} a retiré ${displayName(removed)} du groupe.`) }
        : { kind: "other", text: tr(`${author} left the group.`, `${author} a quitté le groupe.`) };
    }
    case 3: {
      const start = Date.parse(m.timestamp ?? "");
      const end = Date.parse(m.call?.ended_timestamp ?? "");
      const missed = !!selfId && Array.isArray(m.call?.participants) && !m.call.participants.includes(selfId);
      if (missed) return { kind: "call", text: tr(`Missed call from ${author}.`, `Appel manqué de ${author}.`) };
      if (Number.isFinite(start) && Number.isFinite(end)) return { kind: "call", text: tr(`${author} started a call that lasted ${minutes(end - start)}.`, `${author} a démarré un appel qui a duré ${minutes(end - start)}.`) };
      return { kind: "call", text: tr(`${author} started a call.`, `${author} a démarré un appel.`) };
    }
    case 4:
      return { kind: "other", text: tr(`${author} renamed the channel${content ? `: ${content}` : "."}`, `${author} a renommé le salon${content ? ` : ${content}` : "."}`) };
    case 5:
      return { kind: "other", text: tr(`${author} changed the group icon.`, `${author} a changé l'icône du groupe.`) };
    case 6:
      return { kind: "pin", text: tr(`${author} pinned a message to this channel.`, `${author} a épinglé un message dans ce salon.`) };
    case 7:
      return { kind: "join", text: tr(`${author} just showed up. 👋`, `${author} vient d'arriver. 👋`) };
    case 8:
    case 9:
    case 10:
    case 11:
      return { kind: "boost", text: tr(`${author} boosted the server!`, `${author} a boosté le serveur !`) };
    case 12:
      return { kind: "other", text: tr(`${author} added ${content || "a channel"} to this channel.`, `${author} a ajouté ${content || "un salon"} à ce salon.`) };
    case 18:
      return { kind: "other", text: tr(`${author} started a thread${content ? `: ${content}` : "."}`, `${author} a créé un fil${content ? ` : ${content}` : "."}`) };
    default:
      return content ? undefined : { kind: "other", text: tr(`${author}: system message.`, `${author} : message système.`) };
  }
}

const MEDIA_HOST_RE = /^(cdn\.discordapp\.com|media\.discordapp\.net|images-ext-\d+\.discordapp\.net)$/;
export const MEDIA_ROUTE_RE = /^\/media\/([0-9a-f]{24})$/;
export const EMOJI_ROUTE_RE = /^\/emojis\/(\d{15,25})\.png$/;

/**
 * Remembers the Discord media URLs the hub has seen in messages and hands the widget
 * an opaque hub path for each: the proxy only fetches URLs registered here.
 */
export class MediaRegistry {
  private urls = new Map<string, string>();
  private max: number;
  constructor(max = 2000) {
    this.max = max;
  }

  register(url: unknown): string | undefined {
    if (typeof url !== "string") return undefined;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    if (parsed.protocol !== "https:" || !MEDIA_HOST_RE.test(parsed.hostname)) return undefined;
    const key = createHash("sha1").update(url).digest("hex").slice(0, 24);
    if (!this.urls.has(key)) {
      if (this.urls.size >= this.max) this.urls.delete(this.urls.keys().next().value!);
      this.urls.set(key, url);
    }
    return `/m/${DISCORD_ID}/media/${key}`;
  }

  get(key: string): string | undefined {
    return this.urls.get(key);
  }
}

export function emojiPath(id: unknown): string | undefined {
  return isSnowflake(id) ? `/m/${DISCORD_ID}/emojis/${id}.png` : undefined;
}

const TOKEN_RE =
  /<@!?(\d+)>|<@&\d+>|<#\d+>|<(a?):(\w+):(\d+)>|<t:(\d+)(?::\w)?>|<?(https?:\/\/(?:(?!\|\|)[^\s<>])*[^\s<>.,;:!?)\]'"|*~])>?/g;

/** Splits Discord markup into text, links, mentions and custom emojis. */
export function parseParts(content: string, mentions: RpcUser[] = [], channelName: (id: string) => string | undefined = () => undefined): DiscordTextPart[] {
  const names = new Map(mentions.map((u) => [u.id, displayName(u)]));
  const parts: DiscordTextPart[] = [];
  const text = (v: string) => {
    if (!v) return;
    const last = parts[parts.length - 1];
    if (last?.t === "text") last.v += v;
    else parts.push({ t: "text", v });
  };
  let at = 0;
  for (const m of content.matchAll(TOKEN_RE)) {
    text(content.slice(at, m.index));
    at = m.index + m[0].length;
    const [whole, userId, , emojiName, emojiId, unix, url] = m;
    if (userId) parts.push({ t: "mention", v: `@${names.get(userId) ?? tr("user", "utilisateur")}` });
    else if (whole.startsWith("<@&")) parts.push({ t: "mention", v: tr("@role", "@rôle") });
    else if (whole.startsWith("<#")) parts.push({ t: "mention", v: `#${channelName(whole.slice(2, -1)) ?? tr("channel", "salon")}` });
    else if (emojiId && emojiName) parts.push({ t: "emoji", name: emojiName, src: emojiPath(emojiId)! });
    else if (unix)
      text(new Date(Number(unix) * 1000).toLocaleString(getLang() === "fr" ? "fr-FR" : "en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }));
    else if (url) parts.push({ t: "link", v: url });
    else text(whole);
  }
  text(content.slice(at));
  return parts;
}

/** Previews (replies, DM list, notifications) never give a ||spoiler|| away. */
export function maskSpoilers(text: string): string {
  return text.replace(/\|\|([\s\S]+?)\|\|/g, "▒▒▒▒");
}

export function partsToText(parts: DiscordTextPart[]): string {
  return parts.map((p) => (p.t === "emoji" ? `:${p.name}:` : p.v)).join("");
}

/** Kept for compatibility: plain readable text of Discord markup. */
export function readableContent(content: string, mentions: RpcUser[] = []): string {
  return partsToText(parseParts(content, mentions));
}

function cssColor(c: unknown): string | undefined {
  if (typeof c === "number" && c > 0) return `#${c.toString(16).padStart(6, "0")}`;
  if (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)) return c;
  return undefined;
}

const MAX_PREVIEW = 960;

/** Discord's media proxy can resize images: ask for a size fit for the Edge. */
function previewUrl(url: string | undefined, width?: number | null, height?: number | null): string | undefined {
  if (!url) return undefined;
  if (!width || !height || width <= MAX_PREVIEW) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}width=${MAX_PREVIEW}&height=${Math.round((height * MAX_PREVIEW) / width)}`;
}

function attachmentKind(a: RpcAttachment): DiscordAttachment["kind"] {
  const type = a.content_type ?? "";
  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif)$/i.test(a.filename ?? "")) return "image";
  if (type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(a.filename ?? "")) return "video";
  return "file";
}

function clip(text: string | undefined, max: number): string | undefined {
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export interface ParsedMessage {
  message: DiscordMessage;
  /** URLs of the message the widget may ask the hub to open (links, embeds, attachments). */
  links: Set<string>;
}

export function toMessage(
  m: RpcMessage,
  media: MediaRegistry = new MediaRegistry(),
  findReply: (id: string) => DiscordMessage | undefined = () => undefined,
  selfId?: string,
  channelName?: (id: string) => string | undefined,
): ParsedMessage | undefined {
  const author = m.author;
  if (typeof m.id !== "string" || !author || typeof author.id !== "string") return undefined;
  const ts = Date.parse(m.timestamp ?? "");
  const links = new Set<string>();
  const parts = parseParts(m.content ?? "", m.mentions, channelName);
  for (const p of parts) if (p.t === "link") links.add(p.v);

  const attachments: DiscordAttachment[] = (m.attachments ?? []).map((a) => {
    const kind = attachmentKind(a);
    if (a.url) links.add(a.url);
    return {
      name: a.filename ?? tr("file", "fichier"),
      size: a.size ?? 0,
      kind,
      url: a.url,
      width: a.width ?? undefined,
      height: a.height ?? undefined,
      src: kind === "image" ? media.register(previewUrl(a.proxy_url ?? a.url, a.width, a.height)) : undefined,
    };
  });

  const embeds: DiscordEmbed[] = (m.embeds ?? []).map((e) => {
    if (e.url) links.add(e.url);
    const img = e.image ?? (e.type === "image" || e.type === "gifv" ? e.thumbnail : undefined);
    // GIFs and pasted images: like Discord, show only the picture.
    if (e.type === "image" || e.type === "gifv") {
      return { url: e.url, image: media.register(previewUrl(img?.proxy_url ?? img?.url, img?.width, img?.height)) };
    }
    return {
      title: clip(e.title, 200),
      description: clip(e.description, 400),
      url: e.url,
      site: e.provider?.name ?? e.author?.name,
      color: cssColor(e.color),
      image: media.register(previewUrl(img?.proxy_url ?? img?.url, img?.width, img?.height)),
      thumbnail: img ? undefined : media.register(e.thumbnail?.proxy_url ?? e.thumbnail?.url),
    };
  });

  const reactions: DiscordReaction[] = (m.reactions ?? [])
    .filter((r) => r.emoji?.name)
    .map((r) => ({ emoji: r.emoji!.name!, src: emojiPath(r.emoji!.id), count: r.count ?? 1, me: !!r.me }));

  const plain = partsToText(parts);
  // A message that is only a GIF/image link shows the picture, not the URL.
  const only = parts.length === 1 && parts[0]!.t === "link" ? parts[0]!.v : undefined;
  if (only && (m.embeds ?? []).some((e) => (e.type === "gifv" || e.type === "image") && e.url === only)) parts.length = 0;

  const refId = m.message_reference?.message_id;
  // Pins and follows also carry a reference: only replies show it.
  const ref = refId && NORMAL_TYPES.has(m.type ?? 0) ? findReply(refId) : undefined;
  const system = systemText(m, displayName(author, m.nick), selfId);

  return {
    links,
    message: {
      id: m.id,
      authorId: author.id,
      author: displayName(author, m.nick),
      avatar: avatarPath(author.id, author.avatar),
      color: cssColor(m.author_color),
      content: plain,
      parts,
      attachments,
      embeds,
      reactions,
      reply: ref ? { author: ref.author, text: clip(maskSpoilers(ref.content) || (ref.attachments.length ? tr("📎 attachment", "📎 pièce jointe") : ""), 120) ?? "" } : undefined,
      timestamp: Number.isFinite(ts) ? ts : Date.now(),
      edited: !!m.edited_timestamp,
      bot: !!author.bot,
      system,
    },
  };
}

// --- favorites & recents ----------------------------------------------------

/** A voice channel remembered by the hub (favorites, recents) or the pinned text channel. */
export interface Place {
  id: string;
  name: string;
  guildId: string;
  guild?: string;
  guildIcon?: string;
}

/** A direct conversation the hub has seen (Discord's RPC cannot list them). */
export interface DmPlace {
  id: string;
  name: string;
  /** Hub avatar path (only /avatars/ paths: media keys do not survive a restart). */
  icon?: string;
  /** Epoch ms of the last activity seen. */
  lastAt: number;
  preview?: string;
  unread: number;
  /** Group DM (several people). */
  group?: boolean;
  /** Members seen in the conversation (recipients, call, messages), self excluded. */
  members?: DmMember[];
}

export interface DmMember {
  id: string;
  name: string;
  /** Hub avatar path (/avatars/ only). */
  avatar?: string;
}

export const MAX_DM_MEMBERS = 30;

/** Adds members (new names and avatars win), self excluded; same array if nothing changed. */
export function mergeMembers(old: DmMember[] | undefined, add: DmMember[], selfId?: string): DmMember[] {
  const list = [...(old ?? [])];
  let changed = !old;
  for (const m of add) {
    if (!isSnowflake(m.id) || m.id === selfId || !m.name) continue;
    const avatar = isAvatarPath(m.avatar) ? m.avatar : undefined;
    const i = list.findIndex((x) => x.id === m.id);
    if (i < 0) {
      list.push({ id: m.id, name: m.name.slice(0, 80), avatar });
      changed = true;
    } else if (list[i]!.name !== m.name || (avatar && list[i]!.avatar !== avatar)) {
      list[i] = { id: m.id, name: m.name.slice(0, 80), avatar: avatar ?? list[i]!.avatar };
      changed = true;
    }
  }
  return changed ? list.slice(0, MAX_DM_MEMBERS) : old!;
}

const memberOf = (u: RpcUser): DmMember => ({ id: u.id, name: displayName(u), avatar: avatarPath(u.id, u.avatar) });

/**
 * Who belongs to a group, from its recent messages (RPC does not list a group's members):
 * authors and people added are in, people removed (or who left) are out unless they came back.
 */
export function rosterFromMessages(messages: RpcMessage[] = []): { seen: DmMember[]; gone: string[] } {
  const time = (m: RpcMessage) => Date.parse(m.timestamp ?? "") || 0;
  const last = new Map<string, { member: DmMember; in: boolean }>();
  for (const m of [...messages].sort((a, b) => time(a) - time(b))) {
    const author = m.author?.id ? m.author : undefined;
    const target = m.mentions?.[0]?.id ? m.mentions[0] : undefined;
    if (m.type === 2) {
      const out = target ?? author;
      if (out) last.set(out.id, { member: memberOf(out), in: false });
      if (author && target && author.id !== target.id) last.set(author.id, { member: memberOf(author), in: true });
      continue;
    }
    if (author) last.set(author.id, { member: memberOf(author), in: true });
    if (m.type === 1 && target) last.set(target.id, { member: memberOf(target), in: true });
  }
  const all = [...last.values()];
  return { seen: all.filter((x) => x.in).map((x) => x.member), gone: all.filter((x) => !x.in).map((x) => x.member.id) };
}

export interface PlacesFile {
  favorites: Place[];
  recents: Place[];
  /** Text channel shown in the chat instead of the voice channel's chat. */
  chat: Place | null;
  /** Server ids shown in the server column, in order. */
  pinnedGuilds: string[];
  /** Servers recently visited (voice or text channel), most recent first: the server column. */
  recentGuilds: string[];
  /** Known DMs, most recent first. */
  dms: DmPlace[];
  /** Favorite people: we are told when they come to voice. */
  friends: DmMember[];
  /** Favorite channels whose alert is off. */
  quietChannels: string[];
}

export const MAX_FRIENDS = 100;

export const MAX_RECENTS = 8;
export const MAX_RECENT_GUILDS = 8;

/** Moves a server to the front of the recent servers. */
export function pushRecentGuild(recent: string[], guildId: string | undefined): string[] {
  if (!isSnowflake(guildId) || recent[0] === guildId) return recent;
  return [guildId, ...recent.filter((g) => g !== guildId)].slice(0, MAX_RECENT_GUILDS);
}
export const MAX_DMS = 40;
export const MAX_PINNED_GUILDS = 100;

export const isAvatarPath = (v: unknown): v is string => typeof v === "string" && v.startsWith(`/m/${DISCORD_ID}/avatars/`);

function parseDm(v: unknown): DmPlace | undefined {
  const p = (v ?? {}) as Record<string, unknown>;
  if (!isSnowflake(p.id) || typeof p.name !== "string" || !p.name) return undefined;
  return {
    id: p.id,
    name: p.name.slice(0, 80),
    icon: isAvatarPath(p.icon) ? p.icon : undefined,
    lastAt: typeof p.lastAt === "number" && Number.isFinite(p.lastAt) ? p.lastAt : 0,
    preview: typeof p.preview === "string" ? p.preview.slice(0, 200) : undefined,
    unread: clamp(p.unread, 0, 99) ?? 0,
    group: p.group === true || undefined,
    members: Array.isArray(p.members) && p.members.length ? mergeMembers([], p.members as DmMember[]) : undefined,
  };
}

/**
 * Name of a group DM that has none, like Discord shows it: the other members' names
 * ("Lix, OcR"), three at most then "+N".
 */
export function groupName(members: { id: string; name: string }[], selfId?: string): string | undefined {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const m of members) {
    if (m.id === selfId || seen.has(m.id) || !m.name) continue;
    seen.add(m.id);
    names.push(m.name);
  }
  if (!names.length) return undefined;
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
}

/**
 * Adds or updates a DM and moves it to the front. Fields left undefined keep their old value;
 * `unread: "+1"` increments, a number sets it.
 */
export function upsertDm(
  dms: DmPlace[],
  update: {
    id: string;
    name?: string;
    icon?: string;
    lastAt?: number;
    preview?: string;
    unread?: number | "+1";
    group?: boolean;
    members?: DmMember[];
  },
): DmPlace[] {
  const old = dms.find((d) => d.id === update.id);
  const name = update.name?.trim().slice(0, 80) || old?.name;
  if (!name) return dms;
  const unread = update.unread === "+1" ? Math.min(99, (old?.unread ?? 0) + 1) : (update.unread ?? old?.unread ?? 0);
  const group = update.group ?? old?.group;
  const next: DmPlace = {
    id: update.id,
    name,
    // A group has no single face: never one member's avatar.
    icon: group ? undefined : isAvatarPath(update.icon) ? update.icon : old?.icon,
    lastAt: Math.max(update.lastAt ?? 0, old?.lastAt ?? 0),
    preview: update.preview !== undefined ? clip(update.preview, 200) : old?.preview,
    unread,
    group: group || undefined,
    // The full, up-to-date list (see mergeMembers / rosterFromMessages), or the old one.
    members: update.members ?? old?.members,
  };
  return [next, ...dms.filter((d) => d.id !== update.id)].sort((a, b) => b.lastAt - a.lastAt).slice(0, MAX_DMS);
}

/** Name and avatar of the other person of a DM, from its messages (newest first). */
export function dmPeer(messages: DiscordMessage[], selfId?: string): { name: string; icon?: string } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.authorId !== selfId) return { name: m.author, icon: m.avatar };
  }
  return undefined;
}

/** One-line preview of a message for the DM list. */
export function messagePreview(m: DiscordMessage): string {
  return clip(maskSpoilers(m.content).replace(/\s+/g, " ").trim() || (m.attachments.length ? tr("📎 attachment", "📎 pièce jointe") : m.embeds.length ? tr("🔗 link", "🔗 lien") : ""), 200) ?? "";
}

function parsePlace(v: unknown, allowDirect = false): Place | undefined {
  const p = (v ?? {}) as Record<string, unknown>;
  if (!isSnowflake(p.id) || typeof p.name !== "string") return undefined;
  if (!isSnowflake(p.guildId) && !(allowDirect && p.guildId === "")) return undefined;
  return {
    id: p.id,
    name: p.name,
    guildId: p.guildId,
    guild: typeof p.guild === "string" ? p.guild : undefined,
    guildIcon: typeof p.guildIcon === "string" && p.guildIcon.startsWith(`/m/${DISCORD_ID}/icons/`) ? p.guildIcon : undefined,
  };
}

function parseFriends(raw: unknown): DmMember[] {
  const seen = new Set<string>();
  const out: DmMember[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const p = (x ?? {}) as Record<string, unknown>;
    if (!isSnowflake(p.id) || typeof p.name !== "string" || !p.name || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ id: p.id, name: p.name.slice(0, 80), avatar: isAvatarPath(p.avatar) ? p.avatar : undefined });
  }
  return out.slice(0, MAX_FRIENDS);
}

export function parsePlaces(raw: unknown): PlacesFile {
  const v = (raw ?? {}) as Record<string, unknown>;
  const list = (x: unknown) => {
    const seen = new Set<string>();
    return (Array.isArray(x) ? x : []).map((p) => parsePlace(p)).filter((p): p is Place => !!p && !seen.has(p.id) && !!seen.add(p.id));
  };
  const pinned = Array.isArray(v.pinnedGuilds) ? [...new Set(v.pinnedGuilds.filter(isSnowflake))].slice(0, MAX_PINNED_GUILDS) : [];
  const dmSeen = new Set<string>();
  const dms = (Array.isArray(v.dms) ? v.dms : [])
    .map(parseDm)
    .filter((d): d is DmPlace => !!d && !dmSeen.has(d.id) && !!dmSeen.add(d.id))
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, MAX_DMS);
  const recents = list(v.recents).slice(0, MAX_RECENTS);
  // Older files have no recentGuilds: start from the recent voice channels' servers.
  const recentGuilds = [
    ...new Set((Array.isArray(v.recentGuilds) ? v.recentGuilds : recents.map((p) => p.guildId)).filter(isSnowflake)),
  ].slice(0, MAX_RECENT_GUILDS);
  return {
    favorites: list(v.favorites),
    recents,
    chat: parsePlace(v.chat, true) ?? null,
    pinnedGuilds: pinned,
    recentGuilds,
    dms,
    friends: parseFriends(v.friends),
    quietChannels: Array.isArray(v.quietChannels) ? [...new Set(v.quietChannels.filter(isSnowflake))] : [],
  };
}

/** Moves the item `id` by `offset` places (clamped to the list); same array if nothing moves. */
export function moveById<T extends { id: string }>(list: T[], id: string, offset: number): T[] {
  const from = list.findIndex((x) => x.id === id);
  if (from < 0 || !Number.isInteger(offset)) return list;
  const to = Math.max(0, Math.min(list.length - 1, from + offset));
  if (to === from) return list;
  const next = list.filter((_, i) => i !== from);
  next.splice(to, 0, list[from]!);
  return next;
}

/** Moves `place` to the front of the recents. */
export function pushRecent(recents: Place[], place: Place): Place[] {
  return [place, ...recents.filter((p) => p.id !== place.id)].slice(0, MAX_RECENTS);
}
// --- soundboard & notifications ---------------------------------------------

/** GET_SOUNDBOARD_SOUNDS items (snake_case on the wire; camelCase tolerated). */
export function toSound(raw: unknown, guildNames: Map<string, string> = new Map()): DiscordSound | undefined {
  const v = (raw ?? {}) as Record<string, unknown>;
  const id = String(v.sound_id ?? v.soundId ?? "");
  const guildId = String(v.guild_id ?? v.guildId ?? "");
  const name = typeof v.name === "string" ? v.name : "";
  if (!/^\d{1,25}$/.test(id) || !/^(\d{1,25}|DEFAULT)$/.test(guildId) || !name) return undefined;
  if (v.available === false) return undefined;
  const emojiId = v.emoji_id ?? v.emojiId;
  const emojiName = v.emoji_name ?? v.emojiName;
  return {
    id,
    name,
    guildId,
    guild: isSnowflake(guildId) ? guildNames.get(guildId) : tr("Default", "Par défaut"),
    emoji: typeof emojiName === "string" && !emojiId ? emojiName : undefined,
    emojiSrc: emojiPath(emojiId),
  };
}

/** Discord message type of a call ("X started a call"). */
const MESSAGE_TYPE_CALL = 3;

/** NOTIFICATION_CREATE payload: { channel_id, message, icon_url, title, body }. */
export function toNotification(raw: unknown, media: MediaRegistry, now = Date.now()): DiscordNotification | undefined {
  const v = (raw ?? {}) as Record<string, unknown>;
  const channelId = v.channel_id;
  if (!isSnowflake(channelId)) return undefined;
  const msg = (v.message ?? {}) as Record<string, unknown>;
  const direct = !isSnowflake(msg.guild_id);
  const kind: DiscordNotification["kind"] = msg.type === MESSAGE_TYPE_CALL ? "call" : direct ? "dm" : "mention";
  const author = msg.author as RpcUser | undefined;
  const icon = (author?.id && avatarPath(author.id, author.avatar)) || media.register(v.icon_url);
  const ts = Date.parse(typeof msg.timestamp === "string" ? msg.timestamp : "");
  return {
    id: typeof msg.id === "string" ? msg.id : `${channelId}-${now}`,
    kind,
    channelId,
    title: clip(typeof v.title === "string" ? v.title : author ? displayName(author) : "Discord", 80) ?? "Discord",
    body: clip(typeof v.body === "string" ? maskSpoilers(v.body) : "", 200) ?? "",
    icon,
    timestamp: Number.isFinite(ts) ? ts : now,
    direct,
  };
}

/** Text typed into Discord: one line (Enter sends), bounded, no control characters. */
export function cleanOutgoing(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const t = text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  return t ? t.slice(0, 2000) : undefined;
}