import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import type { HubToWidget } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { HubModule } from "../src/module.ts";
import { isAllowedOrigin, isLoopbackHost, startHub, type Hub } from "../src/server.ts";

const echo: HubModule = {
  info: { id: "echo", name: "Echo", version: "1.0.0" },
  handle(action, payload) {
    if (action === "fail") throw new Error("boom");
    return { action, payload };
  },
};

let hub: Hub;
let tmp: string;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-hub-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", version: "test", dataDir: tmp, modules: [echo], log: silentLogger });
});

after(async () => {
  await hub.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function connect(origin?: string, userAgent?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`, {
    ...(origin ? { origin } : {}),
    ...(userAgent ? { headers: { "User-Agent": userAgent } } : {}),
  });
  const queue: HubToWidget[] = [];
  const waiters: ((m: HubToWidget) => void)[] = [];
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString()) as HubToWidget;
    const w = waiters.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  const next = () =>
    new Promise<HubToWidget>((resolve) => {
      const m = queue.shift();
      if (m) resolve(m);
      else waiters.push(resolve);
    });
  return { ws, next };
}

// The engine of the iCUE widget (QtWebEngine 6.9, its default User-Agent) and an ordinary browser.
const ICUE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) QtWebEngine/6.9.3 Chrome/130.0.0.0 Safari/537.36";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) Gecko/20100101 Firefox/153.0";

/** The HTTP status that refused the connection, or undefined when it opened. */
const refusal = (ws: WebSocket) =>
  new Promise<number | undefined>((resolve) => {
    ws.on("unexpected-response", (_req, res) => resolve(res.statusCode));
    ws.on("open", () => resolve(undefined));
    ws.on("error", () => {});
  });

test("origin policy", () => {
  assert.equal(isAllowedOrigin(undefined), true);
  for (const opaque of ["null", "file://", "qrc:/widget"]) {
    assert.equal(isAllowedOrigin(opaque, ICUE_UA), true, `${opaque} from iCUE`);
    assert.equal(isAllowedOrigin(opaque, BROWSER_UA), false, `${opaque} from a browser`);
    assert.equal(isAllowedOrigin(opaque), false, `${opaque} without a User-Agent`);
  }
  assert.equal(isAllowedOrigin("https://evil.example", ICUE_UA), false);
  assert.equal(isAllowedOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedOrigin("https://evil.example"), false);
  assert.equal(isAllowedOrigin("http://localhost.evil.example"), false);
});

test("only a loopback name is served: a site that points its name at 127.0.0.1 is refused", async () => {
  for (const host of [undefined, "", "localhost", "localhost:47821", "LOCALHOST:47821", "127.0.0.1:47821", "[::1]:47821"])
    assert.equal(isLoopbackHost(host), true, String(host));
  for (const host of ["evil.example", "evil.example:47821", "localhost.evil.example:47821", "127.0.0.1.evil.example", "192.168.1.10:47821"])
    assert.equal(isLoopbackHost(host), false, host);

  const get = (host: string | undefined, route = "/health") =>
    new Promise<number>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: hub.port, path: route, setHost: false, headers: host ? { Host: host } : {} }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end();
    });
  assert.equal(await get(`localhost:${hub.port}`), 200);
  assert.equal(await get(`127.0.0.1:${hub.port}`), 200);
  assert.equal(await get(`evil.example:${hub.port}`), 403);
  assert.equal(await get(`localhost:${hub.port}`, "/m/echo/%zz"), 400, "a broken escape never reaches a module");

  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`, { headers: { Host: `evil.example:${hub.port}` } });
  assert.equal(await refusal(ws), 403);
});

test("hello, request/response and errors", async () => {
  const { ws, next } = connect();
  const hello = await next();
  assert.equal(hello.t, "hello");
  assert.deepEqual(hello.t === "hello" && hello.modules.map((m) => m.id), ["echo"]);

  ws.send(JSON.stringify({ t: "req", id: 1, module: "echo", action: "ping", payload: 42 }));
  assert.deepEqual(await next(), { t: "res", id: 1, ok: true, data: { action: "ping", payload: 42 } });

  ws.send(JSON.stringify({ t: "req", id: 2, module: "echo", action: "fail" }));
  assert.deepEqual(await next(), { t: "res", id: 2, ok: false, error: "boom" });

  ws.send(JSON.stringify({ t: "req", id: 3, module: "nope", action: "x" }));
  const res = await next();
  assert.equal(res.t === "res" && res.ok, false);
  ws.close();
});

test("rejects foreign web origins", async () => {
  assert.equal(await refusal(connect("https://evil.example").ws), 403);
});

test("an opaque origin: a sandboxed page is refused, the iCUE widget connects", async () => {
  assert.equal(await refusal(connect("null", BROWSER_UA).ws), 403);
  const { ws } = connect("null", ICUE_UA);
  assert.equal(await refusal(ws), undefined);
  ws.close();
});
