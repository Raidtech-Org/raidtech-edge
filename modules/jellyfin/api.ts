// Jellyfin's HTTP API as EdgeFin uses it (checked against the server's OpenAPI description, 10.9 and later), and the
// search for servers on the local network. The token goes in the Authorization header, never in an address.
import dgram from "node:dgram";
import type { JfServer } from "./types.ts";

export const CLIENT = "EdgeFin";
export const CLIENT_VERSION = "1.0.0";

export type ApiFailure = "offline" | "unauthorized" | "refused";

export class ApiError extends Error {
  kind: ApiFailure;
  status?: number;
  constructor(kind: ApiFailure, message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

/** Header values are quoted: no quote, control character or accent may get through. */
const clean = (s: string) => encodeURIComponent(s).slice(0, 120);

export function authHeader(deviceId: string, token?: string): string {
  const parts = [`Client="${CLIENT}"`, `Device="${clean("Raidtech Edge")}"`, `DeviceId="${clean(deviceId)}"`, `Version="${CLIENT_VERSION}"`];
  if (token) parts.push(`Token="${clean(token)}"`);
  return `MediaBrowser ${parts.join(", ")}`;
}

export type Query = Record<string, string | number | boolean | undefined>;
export type Fetch = typeof fetch;

export interface Api {
  get<T>(route: string, query?: Query): Promise<T>;
  send<T = void>(method: "POST" | "DELETE", route: string, query?: Query, body?: unknown): Promise<T>;
  /** The raw answer (pictures). */
  raw(route: string, query?: Query): Promise<Response>;
  /** A film or a part of it: only the beginning of the answer is timed, the rest lasts as long as it is watched. */
  stream(route: string, opts: { range?: string; signal: AbortSignal }): Promise<Response>;
}

export function createApi(opts: { url: string; deviceId: string; token?: string; fetch?: Fetch; timeoutMs?: number }): Api {
  const { url, deviceId, token, timeoutMs = 15_000 } = opts;
  const doFetch = opts.fetch ?? fetch;

  async function call(method: string, route: string, query?: Query, body?: unknown): Promise<Response> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) q.set(k, String(v));
    const headers: Record<string, string> = { Authorization: authHeader(deviceId, token), Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let r: Response;
    try {
      r = await doFetch(`${url}${route}${q.size ? `?${q}` : ""}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ApiError("offline", (e as Error).message);
    }
    if (r.status === 401) throw new ApiError("unauthorized", `${route}: HTTP 401`, 401);
    if (!r.ok) throw new ApiError(r.status >= 502 && r.status <= 504 ? "offline" : "refused", `${route}: HTTP ${r.status}`, r.status);
    return r;
  }
  const json = async <T>(r: Response): Promise<T> => {
    const text = await r.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError("refused", "not a Jellyfin answer");
    }
  };

  return {
    get: async <T>(route: string, query?: Query) => json<T>(await call("GET", route, query)),
    send: async <T>(method: "POST" | "DELETE", route: string, query?: Query, body?: unknown) => json<T>(await call(method, route, query, body)),
    raw: (route, query) => call("GET", route, { ...query }),
    async stream(route, { range, signal }) {
      const late = new AbortController();
      // Converting from the middle of a film takes a while to begin.
      const timer = setTimeout(() => late.abort(), 60_000);
      const headers: Record<string, string> = { Authorization: authHeader(deviceId, token), "Accept-Encoding": "identity" };
      if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;
      let r: Response;
      try {
        r = await doFetch(`${url}${route}`, { headers, signal: AbortSignal.any([signal, late.signal]) });
      } catch (e) {
        throw new ApiError("offline", (e as Error).message);
      } finally {
        clearTimeout(timer);
      }
      if (!r.ok) {
        void r.body?.cancel();
        throw new ApiError(r.status === 401 ? "unauthorized" : "refused", `${route.split("?")[0]}: HTTP ${r.status}`, r.status);
      }
      return r;
    },
  };
}

/**
 * The addresses to try for what the user typed: as it is when it says http(s), else Jellyfin's port over http, then
 * the plain name over https and http (a server behind a proxy).
 */
export function candidates(typed: string): string[] {
  const t = typed.trim().replace(/\/+$/, "");
  if (!t || /\s/.test(t)) return [];
  const out: string[] = [];
  const add = (u: string) => {
    try {
      const x = new URL(u);
      if ((x.protocol !== "http:" && x.protocol !== "https:") || !x.hostname || x.username || x.password) return;
      const s = (x.origin + x.pathname).replace(/\/+$/, "");
      if (!out.includes(s)) out.push(s);
    } catch {
      // not an address
    }
  };
  if (/^https?:\/\//i.test(t)) {
    add(t);
    const x = out[0] ? new URL(out[0]) : undefined;
    if (x && x.protocol === "http:" && !x.port && x.pathname === "/") add(`http://${x.hostname}:8096`);
  } else if (/^[a-z]+:\/\//i.test(t)) return [];
  else {
    const host = t.split("/")[0]!;
    if (!/:\d+$/.test(host)) add(`http://${host}:8096`);
    add(`https://${t}`);
    add(`http://${t}`);
  }
  return out;
}

/** The server at this address, or an error. */
export async function probe(url: string, doFetch: Fetch = fetch, timeoutMs = 6000): Promise<JfServer> {
  const api = createApi({ url, deviceId: "probe", fetch: doFetch, timeoutMs });
  const info = await api.get<{ ServerName?: string; Version?: string; Id?: string }>("/System/Info/Public");
  if (!info || typeof info.Id !== "string" || typeof info.Version !== "string") throw new ApiError("refused", "not a Jellyfin server");
  return { name: info.ServerName || new URL(url).hostname, url, version: info.Version };
}

/** Asks the local network which Jellyfin servers are there (the server's own discovery, UDP 7359). */
export function discover(waitMs = 1500): Promise<JfServer[]> {
  return new Promise((resolve) => {
    const found = new Map<string, JfServer>();
    const socket = dgram.createSocket("udp4");
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve([...found.values()]);
    };
    const timer = setTimeout(finish, waitMs);
    socket.on("error", finish);
    socket.on("message", (m) => {
      const s = readDiscovery(m.toString("utf8"));
      if (s) found.set(s.url, s);
    });
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.send("Who is JellyfinServer?", 7359, "255.255.255.255", (err) => err && finish());
      } catch {
        finish();
      }
    });
  });
}

/** One answer of the discovery: { Address, Id, Name }. */
export function readDiscovery(text: string): JfServer | undefined {
  try {
    const j = JSON.parse(text) as { Address?: unknown; Name?: unknown };
    if (typeof j.Address !== "string") return undefined;
    const url = candidates(j.Address)[0];
    if (!url || !/^https?:\/\//i.test(j.Address)) return undefined;
    return { name: typeof j.Name === "string" && j.Name ? j.Name.slice(0, 80) : new URL(url).hostname, url };
  } catch {
    return undefined;
  }
}
