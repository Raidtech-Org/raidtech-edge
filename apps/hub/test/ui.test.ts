import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import { getLang, setLang } from "../src/i18n.ts";
import { silentLogger } from "../src/log.ts";
import { DEFAULT_ISLAND_SETTINGS, cleanIslandSettings, stylesReplaced, wearStyle, type StyleInfo, type UiSettings } from "@raidtech/protocol";
import { createUiModule, type UiSettingsSource } from "../src/modules/ui/index.ts";
import { startHub, type Hub } from "../src/server.ts";

let hub: Hub;
let tmp: string;
let uiDir: string;

// Settings as app.ts keeps them: here, in memory.
let current: UiSettings = { blockMouse: false };
const listeners = new Set<(s: UiSettings) => void>();
const settings: UiSettingsSource = {
  get: () => current,
  set(patch) {
    current = { ...current, ...patch };
    for (const fn of listeners) fn(current);
  },
  onChange(fn) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
};

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-ui-"));
  uiDir = path.join(tmp, "ui");
  fs.mkdirSync(uiDir);
  fs.writeFileSync(path.join(uiDir, "app.js"), "console.log(1)");
  fs.writeFileSync(path.join(tmp, "secret.js"), "nope");
  hub = await startHub({ port: 0, host: "127.0.0.1", version: "test", dataDir: tmp, modules: [createUiModule(uiDir, 50, settings)], log: silentLogger });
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

test("settings: read, change (unknown keys ignored), every widget is told", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`);
  const frames: { t: string; id?: number; ok?: boolean; data?: unknown; event?: string; payload?: unknown }[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
  await new Promise((r) => ws.on("open", r));
  const res = async (id: number) => {
    for (let i = 0; i < 100 && !frames.some((f) => f.id === id); i++) await new Promise((r) => setTimeout(r, 10));
    return frames.find((f) => f.id === id);
  };
  ws.send(JSON.stringify({ t: "req", id: 1, module: "ui", action: "settings" }));
  assert.deepEqual((await res(1))?.data, { blockMouse: false });
  ws.send(JSON.stringify({ t: "req", id: 2, module: "ui", action: "set-settings", payload: { blockMouse: true, evil: 1 } }));
  assert.deepEqual((await res(2))?.data, { blockMouse: true });
  assert.deepEqual(frames.find((f) => f.event === "settings")?.payload, { blockMouse: true });
  ws.close();
});

test("settings: lite mode is a boolean, other values are ignored", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`);
  const frames: { t: string; id?: number; data?: unknown; event?: string; payload?: unknown }[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
  await new Promise((r) => ws.on("open", r));
  const res = async (id: number) => {
    for (let i = 0; i < 100 && !frames.some((f) => f.id === id); i++) await new Promise((r) => setTimeout(r, 10));
    return frames.find((f) => f.id === id);
  };
  ws.send(JSON.stringify({ t: "req", id: 1, module: "ui", action: "set-settings", payload: { lite: true } }));
  assert.equal(((await res(1))?.data as UiSettings).lite, true);
  assert.equal((frames.find((f) => f.event === "settings")?.payload as UiSettings).lite, true);
  ws.send(JSON.stringify({ t: "req", id: 2, module: "ui", action: "set-settings", payload: { lite: "no" } }));
  assert.equal(((await res(2))?.data as UiSettings).lite, true);
  ws.close();
});

test("settings: islands are passed to the owner, a string is ignored", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${hub.port}`);
  const frames: { t: string; id?: number; data?: unknown; event?: string; payload?: unknown }[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
  await new Promise((r) => ws.on("open", r));
  const res = async (id: number) => {
    for (let i = 0; i < 100 && !frames.some((f) => f.id === id); i++) await new Promise((r) => setTimeout(r, 10));
    return frames.find((f) => f.id === id);
  };
  const islands = cleanIslandSettings({ enabled: false });
  ws.send(JSON.stringify({ t: "req", id: 1, module: "ui", action: "set-settings", payload: { islands } }));
  assert.deepEqual(((await res(1))?.data as UiSettings).islands, islands);
  ws.send(JSON.stringify({ t: "req", id: 2, module: "ui", action: "set-settings", payload: { islands: "top" } }));
  assert.deepEqual(((await res(2))?.data as UiSettings).islands, islands);
  ws.close();
});

test("island settings: bad values fall back to the defaults; move, top and 3 at once are fixed", () => {
  assert.deepEqual(cleanIslandSettings(undefined), DEFAULT_ISLAND_SETTINGS);
  assert.deepEqual(cleanIslandSettings("x"), DEFAULT_ISLAND_SETTINGS);
  const s = cleanIslandSettings({ enabled: "no", avoid: "fly", position: "left", animations: "yes", max: 9, muted: ["a", 3, "a", "b"], quietInGame: true });
  assert.deepEqual(s, { ...DEFAULT_ISLAND_SETTINGS, muted: ["a", "b"], quietInGame: true });
  // What an older hub saved no longer counts.
  const old = cleanIslandSettings({ avoid: "hide", position: "bottom", max: 1 });
  assert.deepEqual([old.enabled, old.avoid, old.position, old.max], [true, "move", "top", 3]);
  assert.equal(cleanIslandSettings({ enabled: false }).enabled, false);
});

test("island settings: the styles worn are package ids, [] the default look", () => {
  assert.deepEqual(DEFAULT_ISLAND_SETTINGS.skins, []);
  assert.deepEqual(cleanIslandSettings({ skins: ["notch", "sound-aura", "notch"] }).skins, ["notch", "sound-aura"]);
  // What 0.16.20–0.16.22 saved: one skin.
  assert.deepEqual(cleanIslandSettings({ skin: "liquid-glass" }).skins, ["liquid-glass"]);
  assert.deepEqual(cleanIslandSettings({ skin: "" }).skins, []);
  for (const bad of ["Glass", "../x", '"]{}', "", 3, "-x", "a".repeat(65)]) {
    assert.deepEqual(cleanIslandSettings({ skins: [bad] }).skins, []);
    assert.deepEqual(cleanIslandSettings({ skin: bad }).skins, []);
  }
  assert.equal(cleanIslandSettings({ skins: Array.from({ length: 20 }, (_, i) => `s${i}`) }).skins.length, 8);
});

test("wearing a style replaces the one in its slot and the ones it conflicts with", () => {
  const known: StyleInfo[] = [
    { id: "notch", slot: "shape" },
    { id: "glass", slot: "material" },
    { id: "tint" }, // no slot: material
    { id: "aura", slot: "effect" },
    { id: "pill", slot: "shape", conflicts: ["aura"] },
  ];
  assert.deepEqual(wearStyle([], "glass", known), ["glass"]);
  assert.deepEqual(wearStyle(["notch", "glass"], "aura", known), ["notch", "glass", "aura"]);
  assert.deepEqual(wearStyle(["notch", "glass", "aura"], "tint", known), ["notch", "aura", "tint"]);
  assert.deepEqual(wearStyle(["notch", "glass", "aura"], "pill", known), ["glass", "pill"]); // its slot and its conflict
  assert.deepEqual(wearStyle(["pill"], "aura", known), ["aura"]); // the other one's conflict counts too
  assert.deepEqual(wearStyle(["gone", "glass"], "aura", known), ["glass", "aura"]); // uninstalled ones drop
  assert.deepEqual(wearStyle(["glass"], "glass", known), ["glass"]);
  assert.deepEqual(stylesReplaced(["notch", "glass", "aura"], "pill", known), ["notch", "aura"]);
  assert.deepEqual(stylesReplaced(["notch"], "aura", known), []);
  // A whole slot: "slot:<slot>" takes off any style of it, and keeps it off from either side.
  const wide: StyleInfo[] = [...known, { id: "storm", slot: "effect", conflicts: ["slot:material"] }];
  assert.deepEqual(wearStyle(["notch", "glass", "aura"], "storm", wide), ["notch", "storm"]);
  assert.deepEqual(wearStyle(["notch", "storm"], "tint", wide), ["notch", "tint"]);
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
