// FlareSync: the ArcTracker API client (https://arctracker.io/developers/docs) and the keys file.
//
// Public endpoints (/api/items, /quests, /hideout, /projects) need no key and answer the bare JSON.
// User endpoints (/api/v2/user/…) send the app key (X-App-Key: arc_k1_…) and the user's personal key
// (Authorization: Bearer arc_u1_…) and answer { data, meta }, errors { error: { code, message } }.
// 401 bad key, 403 missing scope (or app suspended), 404 no data yet, 429 rate limited (X-RateLimit-Reset).
import { tr } from "../../apps/hub/src/i18n.ts";
import type { FlareSetup, Text } from "./types.ts";

export const API_BASE = "https://arctracker.io";
const UA = "RaidtechEdge-FlareSync/1.0";
const HOUR = 3600_000;

export interface Keys { appKey: string; userKey: string }

// ---- keys.json ----

const APP_PREFIX = "arc_k1_";
const USER_PREFIX = "arc_u1_";

/** A key as pasted: spaces and quotes around it removed. */
function cleanKey(v: unknown): string {
  if (typeof v !== "string") return "";
  let s = v.trim();
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(/^["'`“”‘’\s]+|["'`“”‘’\s]+$/g, "");
  }
  return s;
}

/** Reads keys.json's text: the two keys, or why they can't be used yet. */
export function parseKeys(raw: string): { keys?: Keys; setup: FlareSetup; detail?: Text } {
  const text = raw.replace(/^﻿/, "").trim();
  if (!text) return { setup: "keys-missing" };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { setup: "keys-invalid", detail: { en: "keys.json is not valid JSON: keep the quotes and commas of the template.", fr: "keys.json n'est pas du JSON valide : garde les guillemets et les virgules du modèle." } };
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    return { setup: "keys-invalid", detail: { en: 'keys.json must look like { "appKey": "…", "userKey": "…" }.', fr: 'keys.json doit ressembler à { "appKey": "…", "userKey": "…" }.' } };
  const o = v as Record<string, unknown>;
  const appKey = cleanKey(o.appKey);
  const userKey = cleanKey(o.userKey);
  if (!appKey && !userKey) return { setup: "keys-missing" };
  if (!appKey) return { setup: "keys-missing", detail: { en: `The app key (${APP_PREFIX}…) is missing.`, fr: `La clé d'application (${APP_PREFIX}…) manque.` } };
  if (!userKey) return { setup: "keys-missing", detail: { en: `Your personal key (${USER_PREFIX}…) is missing.`, fr: `Ta clé personnelle (${USER_PREFIX}…) manque.` } };
  if (appKey.startsWith(USER_PREFIX) && userKey.startsWith(APP_PREFIX))
    return { setup: "keys-invalid", detail: { en: "The two keys are swapped: appKey takes arc_k1_…, userKey takes arc_u1_….", fr: "Les deux clés sont inversées : appKey prend arc_k1_…, userKey prend arc_u1_…." } };
  if (!appKey.startsWith(APP_PREFIX))
    return { setup: "keys-invalid", detail: { en: `appKey must start with ${APP_PREFIX} (your app's key from the Developer Dashboard).`, fr: `appKey doit commencer par ${APP_PREFIX} (la clé de ton app, Developer Dashboard).` } };
  if (!userKey.startsWith(USER_PREFIX))
    return { setup: "keys-invalid", detail: { en: `userKey must start with ${USER_PREFIX} (Settings → Developer access).`, fr: `userKey doit commencer par ${USER_PREFIX} (Settings → Developer access).` } };
  if (/\s/.test(appKey) || /\s/.test(userKey))
    return { setup: "keys-invalid", detail: { en: "A key contains spaces: copy it again.", fr: "Une clé contient des espaces : copie-la de nouveau." } };
  return { keys: { appKey, userKey }, setup: "ok" };
}

// ---- client ----

export type ApiErrorKind = "app-key-rejected" | "user-key-rejected" | "scope-missing" | "rate-limited" | "unreachable" | "http";

export class ApiError extends Error {
  kind: ApiErrorKind;
  status: number | undefined;
  /** Scopes named by a 403. */
  scopes: string[];
  /** Rate limited until then (ms). */
  retryAt: number | undefined;
  constructor(kind: ApiErrorKind, message: string, extra: { status?: number; scopes?: string[]; retryAt?: number } = {}) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = extra.status;
    this.scopes = extra.scopes ?? [];
    this.retryAt = extra.retryAt;
  }
}

export interface ApiOptions {
  fetch: typeof fetch;
  keys: () => Keys | undefined;
  now(): number;
  base?: string;
  timeoutMs?: number;
}

export interface Api {
  /** A public endpoint's JSON (no key sent). */
  getPublic(path: string): Promise<unknown>;
  /** A user endpoint's envelope, or null when ArcTracker has no data for it (404). Throws ApiError. */
  getUser(path: string): Promise<{ data: unknown; meta: unknown } | null>;
  /** Rate limited until then (ms), if it is still ahead. */
  retryAt(): number | undefined;
  /** When `need` more user requests fit in `budget` per rolling hour (undefined: now). */
  budgetFreeAt(budget: number, need: number): number | undefined;
}

/** X-RateLimit-Reset (unix seconds, or ms, or seconds from now), else Retry-After. */
function resetAt(h: Headers, now: number): number | undefined {
  const reset = Number(h.get("x-ratelimit-reset") ?? NaN);
  let at: number | undefined;
  if (Number.isFinite(reset) && reset > 0) at = reset > 1e12 ? reset : reset > 1e9 ? reset * 1000 : now + reset * 1000;
  else {
    const ra = h.get("retry-after");
    if (ra) {
      const s = Number(ra);
      at = Number.isFinite(s) ? now + s * 1000 : Date.parse(ra);
    }
  }
  if (at === undefined || !Number.isFinite(at)) return undefined;
  return Math.min(Math.max(at, now), now + 2 * HOUR); // never wait for ever on a wrong clock
}

const unreachable = (err: unknown) =>
  new ApiError("unreachable", err instanceof Error && err.name === "TimeoutError"
    ? tr("ArcTracker is not responding", "ArcTracker ne répond pas")
    : tr("ArcTracker is unreachable", "ArcTracker est injoignable"));

async function errorOf(res: Response): Promise<{ code: string; message: string }> {
  try {
    const b = (await res.json()) as { error?: { code?: unknown; message?: unknown } };
    return { code: typeof b?.error?.code === "string" ? b.error.code : "", message: typeof b?.error?.message === "string" ? b.error.message : "" };
  } catch {
    return { code: "", message: "" };
  }
}

export function createApi(opts: ApiOptions): Api {
  const base = opts.base ?? API_BASE;
  const timeout = opts.timeoutMs ?? 20_000;
  let limitedUntil: number | undefined;
  /** Times of the user requests of the last hour (our own budget, well under ArcTracker's 500/h). */
  const sent: number[] = [];

  const get = (path: string, headers: Record<string, string>) =>
    opts.fetch(base + path, { headers: { Accept: "application/json", "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(timeout) });

  const prune = () => {
    const from = opts.now() - HOUR;
    while (sent.length && sent[0]! <= from) sent.shift();
  };

  return {
    async getPublic(path) {
      let res: Response;
      try {
        res = await get(path, {});
      } catch (err) {
        throw unreachable(err);
      }
      if (!res.ok) throw new ApiError("http", tr(`ArcTracker answered ${res.status}`, `ArcTracker a répondu ${res.status}`), { status: res.status });
      try {
        return await res.json();
      } catch {
        throw new ApiError("http", tr("ArcTracker: unexpected answer", "ArcTracker : réponse inattendue"), { status: res.status });
      }
    },

    async getUser(path) {
      const keys = opts.keys();
      if (!keys) throw new ApiError("user-key-rejected", tr("No keys", "Pas de clés"));
      const now = opts.now();
      if (limitedUntil !== undefined && limitedUntil > now)
        throw new ApiError("rate-limited", tr("ArcTracker rate limit reached", "Limite de requêtes ArcTracker atteinte"), { retryAt: limitedUntil });
      sent.push(now);
      let res: Response;
      try {
        res = await get(path, { "X-App-Key": keys.appKey, Authorization: `Bearer ${keys.userKey}` });
      } catch (err) {
        throw unreachable(err);
      }
      const after = opts.now();
      if (res.status === 429) {
        limitedUntil = resetAt(res.headers, after) ?? after + 15 * 60_000;
        throw new ApiError("rate-limited", tr("ArcTracker rate limit reached", "Limite de requêtes ArcTracker atteinte"), { status: 429, retryAt: limitedUntil });
      }
      if (res.headers.get("x-ratelimit-remaining") === "0") limitedUntil = resetAt(res.headers, after) ?? after + 15 * 60_000;
      if (res.status === 404) return null;
      if (res.status === 401) {
        const e = await errorOf(res);
        const said = `${e.code} ${e.message}`;
        // ArcTracker says which key when it can; without a hint, it's most often the personal key.
        const kind = /user|personal|bearer/i.test(said) ? "user-key-rejected" : /app/i.test(said) ? "app-key-rejected" : "user-key-rejected";
        throw new ApiError(kind, e.message || `HTTP 401`, { status: 401 });
      }
      if (res.status === 403) {
        const e = await errorOf(res);
        const scopes = [...new Set(e.message.match(/\b[a-z_]+:(?:read|write)\b/g) ?? [])];
        if (!scopes.length && /suspend|app key|app_key|INVALID_APP/i.test(`${e.code} ${e.message}`))
          throw new ApiError("app-key-rejected", e.message || "HTTP 403", { status: 403 });
        throw new ApiError("scope-missing", e.message || "HTTP 403", { status: 403, scopes });
      }
      if (!res.ok) throw new ApiError("http", tr(`ArcTracker answered ${res.status}`, `ArcTracker a répondu ${res.status}`), { status: res.status });
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        throw new ApiError("http", tr("ArcTracker: unexpected answer", "ArcTracker : réponse inattendue"), { status: res.status });
      }
      const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
      return b && "data" in b ? { data: b.data, meta: b.meta } : { data: body, meta: undefined };
    },

    retryAt() {
      return limitedUntil !== undefined && limitedUntil > opts.now() ? limitedUntil : undefined;
    },

    budgetFreeAt(budget, need) {
      prune();
      const over = sent.length + need - budget;
      return over > 0 ? sent[over - 1]! + HOUR : undefined;
    },
  };
}
