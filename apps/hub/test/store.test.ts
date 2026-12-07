import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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

test("manifest changelog: sorted newest first, bad entries dropped, never an error", () => {
  const changelog = [
    { version: "1.9.0", notes: ["Older"] },
    { version: "1.10.0", notes: [{ en: "Newer", fr: "Plus récent" }, 42] },
    { version: "v2", notes: ["bad version"] },
    { version: "1.8.0", notes: [] },
    { version: "1.7.0", notes: "not a list" },
    null,
  ];
  assert.deepEqual(parseManifest(manifest({ changelog }), "0.10.0").changelog, [
    { version: "1.10.0", notes: [{ en: "Newer", fr: "Plus récent" }] },
    { version: "1.9.0", notes: ["Older"] },
  ]);
  assert.equal(parseManifest(manifest({ changelog: "nope" }), "0.10.0").changelog, undefined);
  const many = Array.from({ length: 15 }, (_, i) => ({ version: `1.${i}.0`, notes: ["x"] }));
  const kept = parseManifest(manifest({ changelog: many }), "0.10.0").changelog!;
  assert.equal(kept.length, 10);
  assert.equal(kept[0]!.version, "1.14.0");
});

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
  assert.equal(parseManifest(manifest({ addonOf: "arc-raiders", addonOfMin: "1.7.0" }), "0.10.0").addonOf, "arc-raiders");
  assert.equal(parseManifest(manifest({ addonOf: "arc-raiders" }), "0.10.0").addonOfMin, undefined);
  assert.throws(() => parseManifest(manifest({ addonOf: "Bad Id" }), "0.10.0"), /addonOf/);
  assert.throws(() => parseManifest(manifest({ addonOf: "hello" }), "0.10.0"), /addonOf/); // its own id
  assert.throws(() => parseManifest(manifest({ addonOfMin: "1.0.0" }), "0.10.0"), /addonOfMin/); // without addonOf
  assert.throws(() => parseManifest(manifest({ addonOf: "x", addonOfMin: "v1" }), "0.10.0"), /addonOfMin/);
  assert.deepEqual(parseManifest(manifest({ name: { en: "Hello", fr: "Bonjour" } }), "0.10.0").name, { en: "Hello", fr: "Bonjour" });
});

test("cosmetic manifests: a style for the islands and nothing that runs", () => {
  const skin = (over: Record<string, unknown> = {}) => manifest({ hub: undefined, kind: "cosmetic", target: "island", style: "skin.css", ...over });
  const m = parseManifest(skin(), "0.10.0");
  assert.deepEqual([m.kind, m.target, m.style, m.hub, m.view], ["cosmetic", "island", "skin.css", undefined, undefined]);
  assert.throws(() => parseManifest(skin({ hub: "hub.js" }), "0.10.0"), /only a stylesheet/);
  assert.throws(() => parseManifest(skin({ view: "view.js" }), "0.10.0"), /only a stylesheet/);
  assert.throws(() => parseManifest(skin({ addonOf: "discord" }), "0.10.0"), /only a stylesheet/);
  // Its slot and the styles it cannot be worn with.
  const s = parseManifest(skin({ slot: "effect", conflicts: ["notch"] }), "0.10.0");
  assert.deepEqual([s.slot, s.conflicts], ["effect", ["notch"]]);
  assert.equal(parseManifest(skin(), "0.10.0").slot, undefined);
  assert.deepEqual(parseManifest(skin({ conflicts: ["slot:material"] }), "0.10.0").conflicts, ["slot:material"]);
  assert.throws(() => parseManifest(skin({ conflicts: ["slot:dock"] }), "0.10.0"), /conflicts/);
  for (const slot of ["Shape", "dock", 3]) assert.throws(() => parseManifest(skin({ slot }), "0.10.0"), /slot/);
  for (const conflicts of ["notch", [3], ["../x"], ["hello"]]) assert.throws(() => parseManifest(skin({ conflicts }), "0.10.0"), /conflicts/); // "hello" = itself
  assert.throws(() => parseManifest(manifest({ slot: "shape" }), "0.10.0"), /slot/); // an Edge has no slot
  assert.throws(() => parseManifest(skin({ style: undefined }), "0.10.0"), /needs a style/);
  assert.throws(() => parseManifest(skin({ target: "dock" }), "0.10.0"), /target/);
  assert.throws(() => parseManifest(skin({ kind: "theme" }), "0.10.0"), /kind/);
  assert.throws(() => parseManifest(manifest({ target: "island" }), "0.10.0"), /target/); // an Edge has no target
  assert.equal(parseManifest(manifest(), "0.10.0").kind, undefined);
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
  const skinDir = path.join(modulesDir, "glass");
  fs.mkdirSync(skinDir, { recursive: true });
  fs.writeFileSync(path.join(skinDir, "manifest.json"), JSON.stringify({ id: "glass", name: "Glass", version: "1.0.0", sdk: 1, kind: "cosmetic", target: "island", style: "skin.css" }));
  fs.writeFileSync(path.join(skinDir, "skin.css"), '[data-skin="glass"] .hisl-bar { opacity: .9 }');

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
  // A skin: listed with its stylesheet, no error, but no hub module (it is no Edge).
  assert.deepEqual([byId.glass!.kind, byId.glass!.target, byId.glass!.style, byId.glass!.view, byId.glass!.error], ["cosmetic", "island", "/m/store/pkg/glass/skin.css", undefined, undefined]);
  assert.equal(hub.hasModule("glass"), false);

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


// ---------------------------------------------------------------------------
// Catalogue: install, update, revoke, uninstall, erase data, automatic install.

const COMMIT1 = "a".repeat(40);
const COMMIT2 = "b".repeat(40);

/** A fake raw.githubusercontent.com: catalog.json and module files per commit. */
function fakeGitHub() {
  const files = new Map<string, Buffer>();
  let catalog: unknown = { schema: 1, modules: [], revoked: [] };
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const publish = (id: string, version: string, commit: string, answer: string, opts: { corrupt?: boolean; minHub?: string; addonOf?: string; addonOfMin?: string; name?: string } = {}) => {
    const m = { id, name: opts.name ? { en: opts.name, fr: opts.name } : { en: "Weather", fr: "Météo" }, version, author: "me", sdk: 1, minHub: opts.minHub ?? "0.10.0", hub: "hub.js", view: "view.js", icon: "icon.svg", addonOf: opts.addonOf, addonOfMin: opts.addonOfMin };
    const content: Record<string, Buffer> = {
      "manifest.json": Buffer.from(JSON.stringify(m)),
      "hub.js": Buffer.from(`module.exports = () => ({ info: { id: "${id}", name: "W", version: "${version}" }, handle: () => "${answer}" });`),
      "view.js": Buffer.from("/* view */"),
      "icon.svg": Buffer.from("<svg/>"),
    };
    const entry = { id, version, verified: true, commit, path: `modules/${id}`, manifest: m, files: {} as Record<string, unknown> };
    for (const [name, data] of Object.entries(content)) {
      entry.files[name] = { sha256: sha(data), size: data.length };
      files.set(`/raidoudou/raidtech-edge-modules/${commit}/modules/${id}/${name}`, opts.corrupt && name === "hub.js" ? Buffer.from(String(data).replace("W", "X")) : data);
    }
    return entry;
  };
  /** Files of these module ids wait for `release()` (a download still running). */
  let held: { ids: Set<string>; gate: Promise<void>; release(): void } | undefined;
  const doFetch = (async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname.endsWith("/main/catalog.json")) return Response.json(catalog);
    if (held && [...held.ids].some((id) => u.pathname.includes(`/modules/${id}/`))) await held.gate;
    const data = files.get(u.pathname);
    return data ? new Response(new Uint8Array(data)) : new Response("nope", { status: 404 });
  }) as typeof fetch;
  const hold = (...ids: string[]) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    held = { ids: new Set(ids), gate, release: () => { held = undefined; release(); } };
    return held.release;
  };
  return { doFetch, publish, hold, setCatalog: (c: unknown) => (catalog = c) };
}

/** A catalogue with a parent 1.0.0 and an add-on that needs parent >= 1.1.0; returns helpers. */
async function addonSetup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-addon-"));
  const dir = path.join(home, "modules");
  const dataDir = path.join(home, "modules-data");
  const gh = fakeGitHub();
  const parent1 = gh.publish("parent", "1.0.0", COMMIT1, "p1", { name: "Parent" });
  const parent11 = gh.publish("parent", "1.1.0", COMMIT2, "p2", { name: "Parent" });
  const addon = gh.publish("addon", "1.0.0", COMMIT1, "a", { addonOf: "parent", addonOfMin: "1.1.0" });
  gh.setCatalog({ schema: 1, modules: [parent1, addon], revoked: [] });
  const st = createStoreModule({ dir, dataDir, hubVersion: "0.10.0", log: silentLogger, watch: false, catalog: { fetch: gh.doFetch, autoCheck: false } });
  const loadedAtStart = await st.loadAll();
  const h = await startHub({ port: 0, host: "127.0.0.1", version: "0.10.0", dataDir: home, modules: [st, ...loadedAtStart.modules], log: silentLogger });
  st.attach(h);
  const call = (action: string, id?: string) => st.handle(action, id ? { id } : undefined) as Promise<StoreState>;
  const item = (id: string) => st.state().catalog!.modules.find((m) => m.id === id)!;
  const installed = async (id: string, version: string) => {
    await call("install", id);
    await until(() => st.state().packages.find((p) => p.id === id)?.version === version && !st.state().jobs!.some((j) => j.id === id));
  };
  const close = async () => {
    await h.close();
    fs.rmSync(home, { recursive: true, force: true });
  };
  return { gh, parent11, addon, st, call, item, installed, close, dir, dataDir, parent1 };
}

test("an add-on needs its parent", async () => {
  const s = await addonSetup();
  try {
    await s.call("check");
    assert.equal(s.item("addon").addonOf, "parent");
    assert.equal(s.item("addon").compatible, false);
    assert.match(s.item("addon").reason!, /parent/i);
    await assert.rejects(s.call("install", "addon"), /parent/i);

    await s.installed("parent", "1.0.0");
    assert.equal(s.item("addon").compatible, false);
    assert.match(s.item("addon").reason!, /1\.1\.0/);
    await assert.rejects(s.call("install", "addon"), /1\.1\.0/);

    s.gh.setCatalog({ schema: 1, modules: [s.parent11, s.addon], revoked: [] });
    await s.call("check");
    await s.installed("parent", "1.1.0");
    assert.equal(s.item("addon").compatible, true);
    await s.installed("addon", "1.0.0");
    assert.equal(s.st.state().packages.find((p) => p.id === "addon")!.addonOf, "parent");
  } finally {
    await s.close();
  }
});

test("uninstalling the parent removes its add-ons", async () => {
  const s = await addonSetup();
  try {
    s.gh.setCatalog({ schema: 1, modules: [s.parent11, s.addon], revoked: [] });
    await s.call("check");
    await s.installed("parent", "1.1.0");
    await s.installed("addon", "1.0.0");
    fs.mkdirSync(path.join(s.dataDir, "addon"), { recursive: true });
    fs.writeFileSync(path.join(s.dataDir, "addon", "config.json"), "{}");
    const after = await s.call("uninstall", "parent");
    assert.deepEqual(after.packages.map((p) => p.id), []);
    assert.ok(!fs.existsSync(path.join(s.dir, "addon")));
    assert.ok(fs.existsSync(path.join(s.dataDir, "addon")));
  } finally {
    await s.close();
  }
});

test("the parent cannot be uninstalled while its add-on installs; afterwards it takes the add-on along, data kept", async () => {
  const s = await addonSetup();
  try {
    s.gh.setCatalog({ schema: 1, modules: [s.parent11, s.addon], revoked: [] });
    await s.call("check");
    await s.installed("parent", "1.1.0");
    fs.mkdirSync(path.join(s.dataDir, "addon"), { recursive: true });
    fs.writeFileSync(path.join(s.dataDir, "addon", "config.json"), "{}");
    const release = s.gh.hold("addon");
    await s.call("install", "addon");
    await until(() => s.st.state().jobs!.some((j) => j.id === "addon" && j.phase === "downloading"));
    await assert.rejects(s.call("uninstall", "parent"), /Wait for Weather to finish installing/);
    assert.ok(s.st.state().packages.some((p) => p.id === "parent"), "the parent stays");
    release();
    await until(() => s.st.state().packages.find((p) => p.id === "addon")?.version === "1.0.0" && !s.st.state().jobs!.some((j) => j.id === "addon"));
    // Done installing: now the parent goes, with its add-on; the add-on's data stays.
    const after = await s.call("uninstall", "parent");
    assert.deepEqual(after.packages.map((p) => p.id), []);
    assert.ok(!fs.existsSync(path.join(s.dir, "addon")));
    assert.ok(fs.existsSync(path.join(s.dataDir, "addon", "config.json")), "the add-on's data survives");
  } finally {
    await s.close();
  }
});

test("while the parent is being uninstalled, its add-on cannot start installing", async () => {
  const s = await addonSetup();
  try {
    s.gh.setCatalog({ schema: 1, modules: [s.parent11, s.addon], revoked: [] });
    await s.call("check");
    await s.installed("parent", "1.1.0");
    const removing = s.call("uninstall", "parent"); // its "removing" job is set at once
    await assert.rejects(s.call("install", "addon"), /Requires Parent/);
    await removing;
    assert.deepEqual(s.st.state().packages.map((p) => p.id), []);
    assert.ok(!fs.existsSync(path.join(s.dir, "addon")));
  } finally {
    await s.close();
  }
});

test("updating the parent and its add-on at the same time: both succeed", async () => {
  const s = await addonSetup();
  try {
    s.gh.setCatalog({ schema: 1, modules: [s.parent11, s.addon], revoked: [] });
    await s.call("check");
    await s.installed("parent", "1.1.0");
    await s.installed("addon", "1.0.0");
    const COMMIT3 = "c".repeat(40);
    const parent12 = s.gh.publish("parent", "1.2.0", COMMIT3, "p3", { name: "Parent" });
    const addon101 = s.gh.publish("addon", "1.0.1", COMMIT3, "a2", { addonOf: "parent", addonOfMin: "1.1.0" });
    s.gh.setCatalog({ schema: 1, modules: [parent12, addon101], revoked: [] });
    await s.call("check");
    const release = s.gh.hold("parent", "addon");
    await s.call("install", "parent");
    await s.call("install", "addon");
    await until(() => s.st.state().jobs!.filter((j) => j.phase === "downloading").length === 2);
    release();
    await until(() => !s.st.state().jobs!.some((j) => j.phase !== "error") && s.st.state().packages.length === 2);
    const st = s.st.state();
    assert.deepEqual(st.jobs!.filter((j) => j.phase === "error"), [], "no failed job");
    assert.equal(st.packages.find((p) => p.id === "parent")!.version, "1.2.0");
    assert.equal(st.packages.find((p) => p.id === "addon")!.version, "1.0.1");
    assert.ok(fs.existsSync(path.join(s.dir, "addon", "manifest.json")));
  } finally {
    await s.close();
  }
});

test("catalogue: install, update, revoke, uninstall, erase data", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-catalog-"));
  const dir = path.join(home, "modules");
  const dataDir = path.join(home, "modules-data");
  const gh = fakeGitHub();
  const v1 = gh.publish("weather", "1.0.0", COMMIT1, "sunny");
  const tooNew = gh.publish("future", "1.0.0", COMMIT1, "x", { minHub: "9.0.0" });
  gh.setCatalog({ schema: 1, modules: [v1, tooNew, { id: "../evil", commit: COMMIT1 }], revoked: [] });

  const autoDone: string[] = [];
  const st = createStoreModule({
    dir,
    dataDir,
    hubVersion: "0.10.0",
    log: silentLogger,
    watch: false,
    catalog: { fetch: gh.doFetch, autoCheck: false },
    autoInstall: { ids: ["weather"], done: (id) => autoDone.push(id) },
  });
  const loadedAtStart = await st.loadAll();
  const h = await startHub({ port: 0, host: "127.0.0.1", version: "0.10.0", dataDir: home, modules: [st, ...loadedAtStart.modules], log: silentLogger });
  st.attach(h);
  const call = (action: string, id?: string) => st.handle(action, id ? { id } : undefined) as Promise<StoreState>;
  try {
    // Read: the bad entry is dropped, the too-new one is shown as not compatible. Auto-install runs once.
    const s = await call("check");
    assert.deepEqual(s.catalog!.modules.map((m) => m.id).sort(), ["future", "weather"]);
    const future = s.catalog!.modules.find((m) => m.id === "future")!;
    assert.equal(future.compatible, false);
    assert.match(future.reason!, /9\.0\.0/);
    assert.deepEqual(autoDone, ["weather"]);
    assert.ok(h.hasModule("weather"));
    assert.equal(await h.hasModule("weather") && (st.state().packages.find((p) => p.id === "weather")!.source), "store");
    assert.ok(fs.existsSync(path.join(dir, "weather", ".store.json")));
    assert.equal(st.state().catalog!.modules.find((m) => m.id === "weather")!.installed, "1.0.0");

    // Not compatible: refused.
    await call("install", "future");
    await until(() => st.state().jobs!.some((j) => j.id === "future" && j.phase === "error"));
    assert.ok(!fs.existsSync(path.join(dir, "future")));

    // The catalogue icon is served by the hub, at an address that changes with the icon (no stale cache).
    const iconUrl = st.state().catalog!.modules.find((m) => m.id === "weather")!.icon!;
    assert.match(iconUrl, /^\/m\/store\/catalog-icon\/weather\?v=[0-9a-f]{12}$/);
    const icon = await fetch(`http://127.0.0.1:${h.port}${iconUrl}`);
    assert.equal(icon.status, 200);
    assert.equal(await icon.text(), "<svg/>");

    // Update: a new version at another commit; settings in modules-data stay.
    fs.mkdirSync(path.join(dataDir, "weather"), { recursive: true });
    fs.writeFileSync(path.join(dataDir, "weather", "config.json"), "{}");
    const v2 = gh.publish("weather", "1.1.0", COMMIT2, "rainy");
    gh.setCatalog({ schema: 1, modules: [v2], revoked: [] });
    assert.equal((await call("check")).catalog!.modules[0]!.update, true);
    await call("install", "weather");
    await until(() => st.state().packages.find((p) => p.id === "weather")?.version === "1.1.0" && !st.state().jobs!.some((j) => j.id === "weather"));
    assert.equal(await h.hasModule("weather"), true);
    assert.ok(fs.existsSync(path.join(dataDir, "weather", "config.json")));
    assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith(".")), "no staging folder left");

    // A file that does not match its SHA-256: refused, the installed version stays.
    const bad = gh.publish("weather", "1.2.0", "c".repeat(40), "evil", { corrupt: true });
    gh.setCatalog({ schema: 1, modules: [bad], revoked: [] });
    await call("check");
    await call("install", "weather");
    await until(() => st.state().jobs!.some((j) => j.id === "weather" && j.phase === "error"));
    assert.match(st.state().jobs!.find((j) => j.id === "weather")!.message!, /SHA-256/);
    assert.equal(st.state().packages.find((p) => p.id === "weather")!.version, "1.1.0");

    // Withdrawn version: stopped on this PC.
    gh.setCatalog({ schema: 1, modules: [v2], revoked: [{ id: "weather", versions: ["1.1.0"], reason: "broken" }] });
    await call("check");
    assert.equal(h.hasModule("weather"), false);
    assert.match(st.state().packages.find((p) => p.id === "weather")!.error!, /broken/);
    gh.setCatalog({ schema: 1, modules: [v2], revoked: [] });
    await call("check");
    assert.equal(h.hasModule("weather"), true);

    // Uninstall keeps the data; erase-data removes it.
    const after = await call("uninstall", "weather");
    assert.equal(h.hasModule("weather"), false);
    assert.ok(!fs.existsSync(path.join(dir, "weather")));
    assert.deepEqual(after.data, ["weather"]);
    assert.equal(after.catalog!.modules[0]!.installed, undefined);
    const erased = await call("erase-data", "weather");
    assert.deepEqual(erased.data, []);
    assert.ok(!fs.existsSync(path.join(dataDir, "weather")));
  } finally {
    await h.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
