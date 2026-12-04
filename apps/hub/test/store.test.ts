import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import type { EventMessage, HubToWidget, StoreState } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { HubModule } from "../src/module.ts";
import { createStoreModule, parseManifest } from "../src/modules/store/index.ts";
import { installHubSdk } from "../src/sdk.ts";
import { startHub, type Hub } from "../src/server.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-store-"));
const modulesDir = path.join(tmp, "modules");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
before(() => installHubSdk("0.10.0"));

const manifest = (over: Record<string, unknown> = {}) => ({ id: "hello", name: "Hello", version: "1.0.0", sdk: 1, hub: "hub.js", ...over });

/** A module folder: manifest.json, a CommonJS hub.js answering "ping" with `answer`, a view.js. */
function writeModule(id: string, opts: { answer?: string; manifest?: Record<string, unknown>; hub?: string | false } = {}) {
  const dir = path.join(modulesDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const m = manifest({ id, view: "view.js", icon: "icon.svg", ...opts.manifest });
  if (opts.hub === false) delete (m as Record<string, unknown>).hub;
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(m));
  if (opts.hub !== false)
    fs.writeFileSync(
      path.join(dir, "hub.js"),
      opts.hub ??
        `const { tr } = globalThis.RaidtechEdgeHub.i18n;
module.exports = () => ({ info: { id: ${JSON.stringify(id)}, name: "x", version: "1.0.0" }, handle(a) { if (a === "ping") return ${JSON.stringify(opts.answer ?? "pong")}; throw new Error(tr("no", "non")); } });`,
    );
  fs.writeFileSync(path.join(dir, "view.js"), "/* view */");
  fs.writeFileSync(path.join(dir, "icon.svg"), "<svg/>");
  fs.writeFileSync(path.join(dir, "secret.txt"), "not served");
  return dir;
}

test("manifest checks", () => {
  assert.equal(parseManifest(manifest(), "0.10.0").id, "hello");
  assert.throws(() => parseManifest(manifest({ id: "Bad Id" }), "0.10.0"), /id/);
  assert.throws(() => parseManifest(manifest({ id: "store" }), "0.10.0"), /reserved/);
  assert.throws(() => parseManifest(manifest({ sdk: 99 }), "0.10.0"), /newer/);
  assert.throws(() => parseManifest(manifest({ minHub: "0.11.0" }), "0.10.0"), /0\.11\.0/);
  assert.equal(parseManifest(manifest({ minHub: "0.10.0" }), "0.10.0").minHub, "0.10.0");
  assert.throws(() => parseManifest(manifest({ hub: "../../evil.js" }), "0.10.0"), /hub/);
  assert.throws(() => parseManifest(manifest({ view: "C:/x.js" }), "0.10.0"), /view/);
  assert.throws(() => parseManifest(manifest({ style: "view.js" }), "0.10.0"), /style/);
  assert.throws(() => parseManifest(manifest({ name: { fr: "Bonjour" } }), "0.10.0"), /name/);
  assert.throws(() => parseManifest({ ...manifest(), hub: undefined }, "0.10.0"), /neither/);
  assert.deepEqual(parseManifest(manifest({ name: { en: "Hello", fr: "Bonjour" } }), "0.10.0").name, { en: "Hello", fr: "Bonjour" });
});

let hub: Hub;
let store: ReturnType<typeof createStoreModule>;
let builtinStarts = 0;
const builtin = (): HubModule => {
  builtinStarts++;
  return { info: { id: "media", name: "Media", version: "0.1.0" }, handle: () => "builtin" };
};

function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`);
  const msgs: HubToWidget[] = [];
  ws.on("message", (raw) => msgs.push(JSON.parse(raw.toString())));
  let seq = 0;
  const request = (module: string, action: string) =>
    new Promise<{ ok: boolean; data?: unknown; error?: string }>((resolve) => {
      const id = ++seq + 1000;
      const onMsg = (raw: WebSocket.RawData) => {
        const m = JSON.parse(raw.toString());
        if (m.t === "res" && m.id === id) {
          ws.off("message", onMsg);
          resolve(m);
        }
      };
      ws.on("message", onMsg);
      ws.send(JSON.stringify({ t: "req", id, module, action }));
    });
  return { ws, msgs, request, opened: new Promise((r) => ws.once("open", r)) };
}

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
};

test("installed modules: load, serve, reload, remove, replace a built-in", async () => {
  writeModule("hello");
  writeModule("viewonly", { hub: false });
  writeModule("broken", { manifest: { sdk: 42 } });
  fs.mkdirSync(path.join(modulesDir, "legacy"), { recursive: true });
  fs.writeFileSync(
    path.join(modulesDir, "legacy", "index.js"),
    `module.exports = { info: { id: "legacy", name: "Legacy", version: "0.1.0" }, handle: () => "old" };`,
  );
  fs.mkdirSync(path.join(modulesDir, "empty"), { recursive: true });

  store = createStoreModule({ dir: modulesDir, hubVersion: "0.10.0", log: silentLogger, builtins: { media: builtin }, watch: false });
  const installed = await store.loadAll();
  assert.deepEqual(installed.modules.map((m) => m.info.id).sort(), ["hello", "legacy", "viewonly"]);
  assert.equal(installed.replaces.size, 0);

  hub = await startHub({ port: 0, host: "127.0.0.1", version: "0.10.0", dataDir: tmp, modules: [builtin(), store, ...installed.modules], log: silentLogger });
  store.attach(hub);
  const c = connect();
  await c.opened;
  try {

  // State: errors reported, files as hub URLs, a revision.
  const s = (await c.request("store", "list")).data as StoreState;
  const byId = Object.fromEntries(s.packages.map((p) => [p.id, p]));
  assert.match(byId.broken!.error!, /newer/);
  assert.equal(byId.hello!.view, "/m/store/pkg/hello/view.js");
  assert.equal(byId.hello!.icon, "/m/store/pkg/hello/icon.svg");
  assert.ok(byId.hello!.rev);
  assert.equal(byId.legacy!.view, undefined);
  assert.ok(!("empty" in byId));

  assert.equal((await c.request("hello", "ping")).data, "pong");
  assert.equal((await c.request("viewonly", "ping")).ok, false);

  // Only the declared files are served.
  const base = `http://127.0.0.1:${hub.port}/m/store/pkg`;
  assert.equal((await fetch(`${base}/hello/view.js`)).status, 200);
  assert.equal((await fetch(`${base}/hello/icon.svg`)).headers.get("content-type"), "image/svg+xml");
  assert.equal((await fetch(`${base}/hello/secret.txt`)).status, 404);
  assert.equal((await fetch(`${base}/hello/hub.js`)).status, 404);
  assert.equal((await fetch(`${base}/hello/..%2F..%2Fsettings.json`)).status, 404);
  assert.equal((await fetch(`${base}/broken/view.js`)).status, 404);

  // Changed on disk: reloaded with the new code, widgets told.
  const rev = byId.hello!.rev;
  writeModule("hello", { answer: "pong 2", manifest: { version: "1.1.0" } });
  const s2 = await store.rescan();
  const hello2 = s2.packages.find((p) => p.id === "hello")!;
  assert.equal(hello2.version, "1.1.0");
  assert.notEqual(hello2.rev, rev);
  assert.equal((await c.request("hello", "ping")).data, "pong 2");
  await until(() => c.msgs.some((m) => m.t === "evt" && m.module === "store" && m.event === "changed"));

  // An installed module replaces a built-in one, which comes back once it is removed.
  const startsBefore = builtinStarts;
  writeModule("media", { answer: "installed media" });
  await store.rescan();
  assert.equal((await c.request("media", "ping")).data, "installed media");
  assert.equal(store.state().packages.find((p) => p.id === "media")!.overrides, true);
  fs.rmSync(path.join(modulesDir, "media"), { recursive: true });
  await store.rescan();
  assert.equal((await c.request("media", "ping")).data, "builtin");
  assert.equal(builtinStarts, startsBefore + 1);

  // Removed: gone from the hub and the widgets' module list; its data folder stays.
  const dataFolder = path.join(tmp, "modules-data", "hello");
  assert.ok(fs.existsSync(dataFolder));
  fs.rmSync(path.join(modulesDir, "hello"), { recursive: true });
  await store.rescan();
  assert.equal((await c.request("hello", "ping")).ok, false);
  assert.ok(fs.existsSync(dataFolder), "modules-data is kept");
  await until(() =>
    c.msgs.some(
      (m) => m.t === "evt" && m.module === "hub" && m.event === "modules" && !(m as EventMessage<{ id: string }[]>).payload.some((x) => x.id === "hello"),
    ),
  );

  } finally {
    c.ws.close();
    await hub.close();
  }
});
