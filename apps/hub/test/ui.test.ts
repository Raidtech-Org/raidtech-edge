import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import { getLang, setLang } from "../src/i18n.ts";
import { silentLogger } from "../src/log.ts";
import { createUiModule } from "../src/modules/ui/index.ts";
import { startHub, type Hub } from "../src/server.ts";

let hub: Hub;
let tmp: string;
let uiDir: string;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-ui-"));
  uiDir = path.join(tmp, "ui");
  fs.mkdirSync(uiDir);
  fs.writeFileSync(path.join(uiDir, "app.js"), "console.log(1)");
  fs.writeFileSync(path.join(tmp, "secret.js"), "nope");
  hub = await startHub({ port: 0, host: "127.0.0.1", version: "test", dataDir: tmp, modules: [createUiModule(uiDir, 50)], log: silentLogger });
});

after(async () => {
  await hub.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function get(p: string) {
  return new Promise<{ status: number; body: string; type?: string }>((resolve, reject) => {
    // Raw path (no URL normalization) to exercise traversal handling.
    const req = http.request({ host: "127.0.0.1", port: hub.port, path: p }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, type: res.headers["content-type"] }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("serves UI files", async () => {
  const res = await get("/m/ui/app.js?t=123");
  assert.equal(res.status, 200);
  assert.equal(res.body, "console.log(1)");
  assert.match(res.type ?? "", /javascript/);
});

test("serves the standalone page shown on the XENEON EDGE", async () => {
  fs.writeFileSync(path.join(uiDir, "index.html"), "<!DOCTYPE html><title>t</title>");
  const res = await get("/m/ui/index.html");
  assert.equal(res.status, 200);
  assert.match(res.type ?? "", /text\/html/);
});

test("blocks path traversal and unknown types", async () => {
  assert.notEqual((await get("/m/ui/../secret.js")).status, 200);
  assert.notEqual((await get("/m/ui/..%2Fsecret.js")).status, 200);
  assert.equal((await get("/m/ui/missing.js")).status, 404);
  assert.equal((await get("/m/ui/app.exe")).status, 404);
});

test("language: English in hello, set-lang tells every widget", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`);
  const frames: { t: string; lang?: string; module?: string; event?: string; payload?: { lang: string } }[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ t: "req", id: 1, module: "ui", action: "set-lang", payload: { lang: "fr" } }));
  for (let i = 0; i < 100 && !frames.some((f) => f.event === "lang"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(frames.find((f) => f.t === "hello")?.lang, "en");
  assert.equal(frames.find((f) => f.event === "lang")?.payload?.lang, "fr");
  assert.equal(getLang(), "fr");
  setLang("en");
  ws.close();
});

test("broadcasts 'changed' when the bundle is rebuilt", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`);
  const changed = new Promise<unknown>((resolve) => {
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t === "evt" && msg.module === "ui" && msg.event === "changed") resolve(msg.payload);
    });
  });
  await new Promise((r) => ws.on("open", r));
  fs.writeFileSync(path.join(uiDir, "app.js"), "console.log(2)");
  const payload = (await changed) as { version: number };
  assert.equal(typeof payload.version, "number");
  ws.close();
});
