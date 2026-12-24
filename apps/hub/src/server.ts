import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import {
  HUB_EVENTS_ID,
  PROTOCOL_VERSION,
  isRequest,
  type EventMessage,
  type HelloMessage,
  type ResponseMessage,
} from "@raidtech/protocol";
import { getLang } from "./i18n.ts";
import type { Logger } from "./log.ts";
import type { HubModule, ModuleContext } from "./module.ts";

export interface HubOptions {
  port: number;
  /** Interface to bind. Always loopback by default: the hub must never be reachable from the network. */
  host?: string;
  version: string;
  dataDir: string;
  modules: HubModule[];
  log: Logger;
  /** Called whenever the number of connected widgets changes (tray status). */
  onClientsChanged?(count: number): void;
}

export interface Hub {
  port: number;
  /** Starts a module while running and tells every widget. False if the id is invalid, taken or the start failed. */
  addModule(mod: HubModule): Promise<boolean>;
  /** Stops and removes a running module and tells every widget. */
  removeModule(id: string): Promise<void>;
  hasModule(id: string): boolean;
  close(): Promise<void>;
}

/**
 * Browsers always send an Origin header on WebSocket upgrades. We only accept
 * the iCUE widget runtime (local file / Qt resource / opaque origin) and local
 * dev servers, so a random website open in the user's browser cannot drive the hub.
 * A website can have an opaque origin too (<iframe sandbox>), so iCUE is told apart by
 * its engine in the User-Agent, which a page cannot change on a WebSocket.
 */
export function isAllowedOrigin(origin: string | undefined, userAgent = ""): boolean {
  if (origin === undefined || origin === "") return true;
  if (origin === "null" || /^(file|qrc):/i.test(origin)) return /\bQtWebEngine\//.test(userAgent);
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

/**
 * The hub only listens on loopback, but a website can point its own name at 127.0.0.1 (DNS rebinding) and then read
 * the hub's pages as its own. Its requests still carry its name in Host: only a loopback name is served.
 * No Host at all (HTTP/1.0, a script) is no browser.
 */
export function isLoopbackHost(host: string | undefined): boolean {
  if (host === undefined || host === "") return true;
  const name = host.replace(/:\d+$/, "").toLowerCase();
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}

const MODULE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export async function startHub(opts: HubOptions): Promise<Hub> {
  const { log } = opts;
  const clients = new Set<WebSocket>();
  const modules = new Map<string, HubModule>();

  const acceptable = (mod: HubModule) => {
    if (!MODULE_ID_RE.test(mod.info.id) || mod.info.id === HUB_EVENTS_ID) {
      log.warn(`skipping module with invalid id "${mod.info.id}"`);
      return false;
    }
    if (modules.has(mod.info.id)) {
      log.warn(`duplicate module id "${mod.info.id}", keeping the first one`);
      return false;
    }
    return true;
  };

  for (const mod of opts.modules) if (acceptable(mod)) modules.set(mod.info.id, mod);

  const send =(ws: WebSocket, msg: HelloMessage | ResponseMessage | EventMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };

  const contextFor = (mod: HubModule): ModuleContext => {
    const dir = path.join(opts.dataDir, "modules-data", mod.info.id);
    return {
      log: log.child(mod.info.id),
      dir,
      broadcast(event, payload) {
        const msg: EventMessage = { t: "evt", module: mod.info.id, event, payload };
        for (const ws of clients) send(ws, msg);
      },
      clientCount: () => clients.size,
    };
  };

  /** Starts a registered module; a module that fails to start is dropped, the hub keeps running. */
  const startModule = async (id: string, mod: HubModule) => {
    try {
      const ctx = contextFor(mod);
      fs.mkdirSync(ctx.dir, { recursive: true });
      await mod.start?.(ctx);
      log.info(`module ready: ${id} v${mod.info.version}`);
      return true;
    } catch (err) {
      log.error(`module "${id}" failed to start, disabled:`, err);
      modules.delete(id);
      return false;
    }
  };
  for (const [id, mod] of [...modules]) await startModule(id, mod);

  const announceModules = () => {
    const msg: EventMessage = { t: "evt", module: HUB_EVENTS_ID, event: "modules", payload: [...modules.values()].map((m) => m.info) };
    for (const ws of clients) send(ws, msg);
  };

  const notifyClients = () => {
    opts.onClientsChanged?.(clients.size);
    for (const mod of modules.values()) {
      try {
        mod.onClientsChanged?.(clients.size);
      } catch (err) {
        log.error(`module "${mod.info.id}" onClientsChanged failed:`, err);
      }
    }
  };

  const server = http.createServer(async (req, res) => {
    if (!isLoopbackHost(req.headers.host)) {
      res.writeHead(403);
      res.end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      // Modules decode their part of the path: a broken escape ("%zz") is refused here, once.
      decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    // Resources (icons…) are loaded by the widget with <img>; allow any origin to read them.
    res.setHeader("Access-Control-Allow-Origin", "*");

    if (url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, version: opts.version, modules: [...modules.keys()] }));
      return;
    }

    const m = /^\/m\/([a-z0-9-]+)(\/.*)$/.exec(url.pathname);
    const mod = m ? modules.get(m[1]!) : undefined;
    if (m && mod?.http) {
      try {
        if (await mod.http(m[2]!, req, res)) return;
      } catch (err) {
        log.error(`http handler of "${mod.info.id}" failed:`, err);
        if (!res.headersSent) res.writeHead(500);
        res.end();
        return;
      }
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on("upgrade", (req, socket, head) => {
    const origin = req.headers.origin;
    const userAgent = req.headers["user-agent"];
    if (!isAllowedOrigin(origin, userAgent) || !isLoopbackHost(req.headers.host)) {
      log.warn(`rejected WebSocket from origin ${origin}, host ${req.headers.host} (${userAgent ?? "no User-Agent"})`);
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws, req: http.IncomingMessage) => {
    clients.add(ws);
    log.info(`widget connected (origin: ${req.headers.origin ?? "none"}), ${clients.size} client(s)`);
    send(ws, {
      t: "hello",
      protocol: PROTOCOL_VERSION,
      hubVersion: opts.version,
      modules: [...modules.values()].map((m) => m.info),
      lang: getLang(),
    });
    notifyClients();

    ws.on("message", async (raw, isBinary) => {
      if (isBinary) return;
      let msg: unknown;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!isRequest(msg)) return;
      const mod = modules.get(msg.module);
      if (!mod) {
        send(ws, { t: "res", id: msg.id, ok: false, error: `unknown module "${msg.module}"` });
        return;
      }
      try {
        const data = await mod.handle(msg.action, msg.payload);
        send(ws, { t: "res", id: msg.id, ok: true, data: data ?? null });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        log.warn(`${msg.module}.${msg.action} failed: ${error}`);
        send(ws, { t: "res", id: msg.id, ok: false, error });
      }
    });

    ws.on("close", () => {
      clients.delete(ws);
      log.info(`widget disconnected, ${clients.size} client(s)`);
      notifyClients();
    });
    ws.on("error", (err) => log.warn("socket error:", err.message));
  });

  const listen = (srv: http.Server, port: number, host: string) =>
    new Promise<void>((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(port, host, () => {
        srv.off("error", reject);
        resolve();
      });
    });

  await listen(server, opts.port, opts.host ?? "127.0.0.1");
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : opts.port;

  // "localhost" may resolve to ::1 first in Chromium: also listen on IPv6 loopback when available.
  const servers = [server];
  if (!opts.host) {
    const v6 = http.createServer((req, res) => server.emit("request", req, res));
    v6.on("upgrade", (req, socket, head) => server.emit("upgrade", req, socket, head));
    try {
      await listen(v6, port, "::1");
      servers.push(v6);
    } catch {
      // No IPv6 loopback on this machine: fine.
    }
  }
  log.info(`listening on ws://localhost:${port}`);

  return {
    port,
    async addModule(mod) {
      if (!acceptable(mod)) return false;
      modules.set(mod.info.id, mod);
      const ok = await startModule(mod.info.id, mod);
      if (ok) {
        try {
          mod.onClientsChanged?.(clients.size);
        } catch (err) {
          log.error(`module "${mod.info.id}" onClientsChanged failed:`, err);
        }
        announceModules();
      }
      return ok;
    },
    async removeModule(id) {
      const mod = modules.get(id);
      if (!mod) return;
      modules.delete(id);
      announceModules();
      try {
        await mod.stop?.();
      } catch (err) {
        log.error(`module "${id}" failed to stop:`, err);
      }
      log.info(`module removed: ${id}`);
    },
    hasModule: (id) => modules.has(id),
    async close() {
      for (const ws of clients) ws.terminate();
      wss.close();
      await Promise.all(servers.map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
      for (const mod of modules.values()) {
        try {
          await mod.stop?.();
        } catch (err) {
          log.error(`module "${mod.info.id}" failed to stop:`, err);
        }
      }
    },
  };
}
