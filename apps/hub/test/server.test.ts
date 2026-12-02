import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import type { HubToWidget } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { HubModule } from "../src/module.ts";
import { isAllowedOrigin, startHub, type Hub } from "../src/server.ts";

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

function connect(origin?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`, origin ? { origin } : {});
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

test("origin policy", () => {
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin("null"), true);
  assert.equal(isAllowedOrigin("file://"), true);
  assert.equal(isAllowedOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedOrigin("https://evil.example"), false);
  assert.equal(isAllowedOrigin("http://localhost.evil.example"), false);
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
  const { ws } = connect("https://evil.example");
  const status = await new Promise<number | undefined>((resolve) => {
    ws.on("unexpected-response", (_req, res) => resolve(res.statusCode));
    ws.on("open", () => resolve(undefined));
    ws.on("error", () => {});
  });
  assert.equal(status, 403);
});
