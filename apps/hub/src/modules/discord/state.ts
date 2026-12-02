/** Pure helpers for the Discord module (unit-tested, no I/O). */
import { DISCORD_ID, type DiscordVoiceUser } from "@raidtech/protocol";

export interface DiscordConfig {
  clientId: string;
  clientSecret: string;
  /** Must also be listed in the application's OAuth2 redirects. */
  redirectUri: string;
}

export const SCOPES = ["rpc", "rpc.voice.read", "rpc.voice.write"];

const SNOWFLAKE_RE = /^\d{15,25}$/;
const AVATAR_HASH_RE = /^(a_)?[0-9a-f]{32}$/;
export const AVATAR_ROUTE_RE = /^\/avatars\/(\d{15,25})\/((?:a_)?[0-9a-f]{32})\.png$/;

export function defaultDiscordConfig() {
  return {
    _aide:
      "Crée une application sur https://discord.com/developers/applications, copie son Application ID et son Client Secret ci-dessous, " +
      "et ajoute http://localhost dans OAuth2 > Redirects. Guide complet : docs/DISCORD.md du projet Raidtech Edge.",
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
  if (!SNOWFLAKE_RE.test(clientId)) warnings.push('"clientId" must be the numeric Application ID');
  if (!clientSecret) warnings.push('"clientSecret" is required');
  if (warnings.length) return { warnings };
  return { config: { clientId, clientSecret, redirectUri }, warnings };
}

export interface StoredTokens {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
}

/** Tokens saved for another application id are ignored. */
export function parseTokens(raw: unknown, clientId: string): StoredTokens | undefined {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (v.clientId !== clientId) return undefined;
  if (typeof v.accessToken !== "string" || typeof v.refreshToken !== "string" || typeof v.expiresAt !== "number") return undefined;
  return { clientId, accessToken: v.accessToken, refreshToken: v.refreshToken, expiresAt: v.expiresAt };
}

/** Converts an OAuth2 token endpoint response. */
export function tokensFromResponse(clientId: string, body: unknown, now = Date.now()): StoredTokens {
  const v = (body ?? {}) as Record<string, unknown>;
  if (typeof v.access_token !== "string" || typeof v.refresh_token !== "string") {
    throw new Error(`unexpected token response: ${JSON.stringify(v.error_description ?? v.error ?? v).slice(0, 200)}`);
  }
  const expiresIn = typeof v.expires_in === "number" ? v.expires_in : 604800;
  return { clientId, accessToken: v.access_token, refreshToken: v.refresh_token, expiresAt: now + expiresIn * 1000 };
}

export function avatarPath(userId: string, hash: unknown): string | undefined {
  if (typeof hash !== "string" || !AVATAR_HASH_RE.test(hash) || !SNOWFLAKE_RE.test(userId)) return undefined;
  return `/m/${DISCORD_ID}/avatars/${userId}/${hash}.png`;
}

export interface RpcUser {
  id: string;
  username?: string;
  global_name?: string | null;
  avatar?: string | null;
}

/** One element of `voice_states` (GET_SELECTED_VOICE_CHANNEL) or a VOICE_STATE_* payload. */
export interface RpcVoiceState {
  nick?: string | null;
  mute?: boolean; // muted locally by *us*
  user?: RpcUser;
  voice_state?: { mute?: boolean; deaf?: boolean; self_mute?: boolean; self_deaf?: boolean; suppress?: boolean };
}

export function displayName(user: RpcUser, nick?: string | null): string {
  return nick || user.global_name || user.username || "?";
}

export function toVoiceUser(vs: RpcVoiceState, speaking: boolean): DiscordVoiceUser | undefined {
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
  };
}
