import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cacheArt, epicLaunchUri, parseCatcache, parseEpicItem, readEpic } from "../../../modules/edgeplay/epic.ts";

const FORTNITE = JSON.stringify({
  AppName: "Fortnite",
  DisplayName: "Fortnite",
  InstallLocation: "Z:\\Jeux\\Fortnite\\Fortnite",
  InstallSize: 123456,
  CatalogNamespace: "fn",
  CatalogItemId: "4fe7",
  bIsIncompleteInstall: false,
  MainGameAppName: "Fortnite",
});

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "edgeplay-epic-"));
}

async function withFetch<T>(fn: typeof fetch, run: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = fn;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

const noFetch = (() => {
  throw new Error("network call");
}) as unknown as typeof fetch;

test("parseEpicItem reads a game manifest", () => {
  assert.deepEqual(parseEpicItem(FORTNITE), {
    appName: "Fortnite",
    displayName: "Fortnite",
    installLocation: "Z:\\Jeux\\Fortnite\\Fortnite",
    installSize: 123456,
    namespace: "fn",
    itemId: "4fe7",
  });
});

test("parseEpicItem rejects DLC, incomplete installs and invalid JSON", () => {
  assert.equal(parseEpicItem(JSON.stringify({ ...JSON.parse(FORTNITE), AppName: "Dlc1" })), null);
  assert.equal(parseEpicItem(JSON.stringify({ ...JSON.parse(FORTNITE), bIsIncompleteInstall: true })), null);
  assert.equal(parseEpicItem("{ half written"), null);
});

test("epicLaunchUri encodes each part", () => {
  assert.equal(
    epicLaunchUri({ namespace: "fn", itemId: "4fe7", appName: "Fortnite", displayName: "", installLocation: "", installSize: 0 }),
    "com.epicgames.launcher://apps/fn%3A4fe7%3AFortnite?action=launch&silent=true",
  );
});

test("parseCatcache maps key images and ignores non-https", () => {
  const items = [
    {
      id: "4fe7",
      keyImages: [
        { type: "DieselGameBoxTall", url: "https://cdn/tall" },
        { type: "DieselGameBox", url: "http://cdn/wide" },
        { type: "DieselGameBoxLogo", url: "https://cdn/logo" },
        { type: "Thumbnail", url: "https://cdn/thumb" },
      ],
    },
  ];
  const map = parseCatcache(Buffer.from(JSON.stringify(items)).toString("base64"));
  assert.deepEqual(map.get("4fe7"), { cover: "https://cdn/tall", logo: "https://cdn/logo" });
  assert.equal(parseCatcache("not base64 json").size, 0);
  assert.equal(parseCatcache("").size, 0);
});

test("readEpic lists a manifest without catcache and never fetches", async () => {
  const root = tmp();
  const manifests = path.join(root, "Epic", "EpicGamesLauncher", "Data", "Manifests");
  fs.mkdirSync(manifests, { recursive: true });
  fs.writeFileSync(path.join(manifests, "A.item"), FORTNITE);
  fs.writeFileSync(path.join(manifests, "B.item"), "{ broken");
  const games = await withFetch(noFetch, () => readEpic(path.join(root, "art"), root));
  assert.equal(games.length, 1);
  assert.equal(games[0]!.id, "epic:Fortnite");
  assert.equal(games[0]!.source, "epic");
  assert.equal(games[0]!.sizeOnDisk, 123456);
  assert.equal(games[0]!.updatePending, false);
  assert.equal(games[0]!.launch, "com.epicgames.launcher://apps/fn%3A4fe7%3AFortnite?action=launch&silent=true");
  assert.deepEqual(games[0]!.art, {});
});

test("readEpic returns [] when Epic is not installed", async () => {
  assert.deepEqual(await readEpic(path.join(tmp(), "art"), tmp()), []);
});

test("readEpic downloads covers through the cache", async () => {
  const root = tmp();
  const data = path.join(root, "Epic", "EpicGamesLauncher", "Data");
  fs.mkdirSync(path.join(data, "Manifests"), { recursive: true });
  fs.mkdirSync(path.join(data, "Catalog"), { recursive: true });
  fs.writeFileSync(path.join(data, "Manifests", "A.item"), FORTNITE);
  const catalog = [{ id: "4fe7", keyImages: [{ type: "DieselGameBoxTall", url: "https://cdn/tall" }] }];
  fs.writeFileSync(path.join(data, "Catalog", "catcache.bin"), Buffer.from(JSON.stringify(catalog)).toString("base64"));
  const ok = (async () =>
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } })) as unknown as typeof fetch;
  const games = await withFetch(ok, () => readEpic(path.join(root, "art"), root));
  const cover = games[0]!.art.cover;
  assert.ok(cover?.endsWith(".png"));
  assert.deepEqual([...fs.readFileSync(cover as string)], [1, 2, 3]);
});

test("readEpic: the DieselGameBox image is both hero and header", async () => {
  const root = tmp();
  const data = path.join(root, "Epic", "EpicGamesLauncher", "Data");
  fs.mkdirSync(path.join(data, "Manifests"), { recursive: true });
  fs.mkdirSync(path.join(data, "Catalog"), { recursive: true });
  fs.writeFileSync(path.join(data, "Manifests", "A.item"), FORTNITE);
  const catalog = [{ id: "4fe7", keyImages: [{ type: "DieselGameBox", url: "https://cdn/wide" }] }];
  fs.writeFileSync(path.join(data, "Catalog", "catcache.bin"), Buffer.from(JSON.stringify(catalog)).toString("base64"));
  const ok = (async () =>
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } })) as unknown as typeof fetch;
  const games = await withFetch(ok, () => readEpic(path.join(root, "art"), root));
  assert.ok(games[0]!.art.hero?.endsWith(".png"));
  assert.equal(games[0]!.art.header, games[0]!.art.hero);
  assert.equal(games[0]!.art.cover, undefined);
});

test("cacheArt returns an existing file without fetching", async () => {
  const dir = tmp();
  const url = "https://cdn/tall";
  const file = path.join(dir, `epic-${createHash("sha1").update(url).digest("hex")}.jpg`);
  fs.writeFileSync(file, "x");
  assert.equal(await withFetch(noFetch, () => cacheArt(url, dir)), file);
});

test("cacheArt writes through a temp file: a half-written one is never served nor left behind", async () => {
  const dir = tmp();
  const url = "https://cdn/tall";
  const base = path.join(dir, `epic-${createHash("sha1").update(url).digest("hex")}`);
  fs.writeFileSync(`${base}.png.tmp`, "trunc"); // left by a download killed mid-write
  assert.equal(await withFetch(noFetch, () => cacheArt(url, dir)), undefined);
  const ok = (async () =>
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } })) as unknown as typeof fetch;
  assert.equal(await withFetch(ok, () => cacheArt(url, dir)), `${base}.png`);
  assert.deepEqual([...fs.readFileSync(`${base}.png`)], [1, 2, 3]);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(`${base}.png`)]);
});

test("cacheArt refuses http, non-image and failed responses", async () => {
  const dir = tmp();
  assert.equal(await withFetch(noFetch, () => cacheArt("http://cdn/x", dir)), undefined);
  const html = (async () => new Response("<html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
  assert.equal(await withFetch(html, () => cacheArt("https://cdn/x", dir)), undefined);
  assert.equal(await withFetch(noFetch, () => cacheArt("https://cdn/x", dir)), undefined);
  const big = (async () =>
    new Response("x", { headers: { "content-type": "image/jpeg", "content-length": String(16 * 1024 * 1024) } })) as unknown as typeof fetch;
  assert.equal(await withFetch(big, () => cacheArt("https://cdn/x", dir)), undefined);
});
