import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { HubUpdateState } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { ModuleContext } from "../src/module.ts";
import { cleanDownloads, createUpdateModule, isNewer, isTrustedAssetUrl, REPO, splitNotes } from "../src/modules/update/index.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-update-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const EXE = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(1000, 7)]);
const ASSET_URL = `https://github.com/${REPO}/releases/download/v0.4.0/RaidtechEdgeHub.exe`;

type FakeRelease = { tag_name: string; body?: string; draft?: boolean; prerelease?: boolean };

function fakeFetch(opts: {
  tag?: string;
  status?: number;
  body?: Buffer;
  digest?: string;
  url?: string;
  notes?: string;
  list?: FakeRelease[] | "error";
}): typeof fetch {
  const body = opts.body ?? EXE;
  return (async (input: string | URL) => {
    const url = String(input);
    if (url.includes("/releases?")) {
      if (opts.list === "error") return new Response("{}", { status: 500 });
      return Response.json(opts.list ?? []);
    }
    if (url.includes("api.github.com")) {
      if (opts.status) return new Response("{}", { status: opts.status });
      return Response.json({
        tag_name: opts.tag ?? "v0.4.0",
        body: opts.notes ?? "",
        assets: [
          {
            name: "RaidtechEdgeHub.exe",
            browser_download_url: opts.url ?? ASSET_URL,
            size: body.length,
            digest: opts.digest ?? `sha256:${createHash("sha256").update(body).digest("hex")}`,
          },
        ],
      });
    }
    return new Response(new Uint8Array(body));
  }) as typeof fetch;
}

function setup(fetchImpl: typeof fetch, canInstall = true) {
  const events: HubUpdateState[] = [];
  const launched: string[] = [];
  const mod = createUpdateModule({
    current: "0.3.0",
    canInstall,
    reason: () => "dev",
    fetch: fetchImpl,
    autoCheck: false,
    downloadDir: path.join(tmp, String(Math.random())),
    launch: async (file) => {
      launched.push(file);
      return true;
    },
  });
  const ctx: ModuleContext = {
    log: silentLogger,
    dir: tmp,
    broadcast: (_e, p) => events.push(structuredClone(p as HubUpdateState)),
    clientCount: () => 1,
  };
  mod.start?.(ctx);
  const until = async (pred: (s: HubUpdateState) => boolean) => {
    for (let i = 0; i < 200; i++) {
      if (events.some(pred)) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timeout");
  };
  return { mod, events, launched, until };
}

test("compares versions", () => {
  assert.ok(isNewer("v0.4.0", "0.3.0"));
  assert.ok(isNewer("0.10.0", "0.9.9"));
  assert.ok(isNewer("1.0", "0.9.9"));
  assert.ok(!isNewer("0.3.0", "0.3.0"));
  assert.ok(!isNewer("0.2.9", "0.3.0"));
  assert.ok(!isNewer("nightly", "0.3.0"));
});

test("only trusts this repository's release downloads", () => {
  assert.ok(isTrustedAssetUrl(ASSET_URL));
  assert.ok(!isTrustedAssetUrl(`http://github.com/${REPO}/releases/download/v1/x.exe`));
  assert.ok(!isTrustedAssetUrl("https://github.com/evil/repo/releases/download/v1/x.exe"));
  assert.ok(!isTrustedAssetUrl("https://example.com/x.exe"));
});

test("check reports an available update", async () => {
  const { mod } = setup(fakeFetch({}));
  const s = (await mod.handle("check", undefined)) as HubUpdateState;
  assert.equal(s.available, true);
  assert.equal(s.latest, "0.4.0");
  assert.equal(s.phase, "idle");
});

test("splits the English notes from the hidden French ones", () => {
  const n = splitNotes("1.0.0", "**New** thing.\r\n\r\n- a\r\n\r\n<!-- fr\r\n**Nouveau** truc.\r\n\r\n- a\r\n-->\r\n");
  assert.deepEqual(n, { version: "1.0.0", en: "**New** thing.\n\n- a", fr: "**Nouveau** truc.\n\n- a" });
  assert.deepEqual(splitNotes("1.0.0", "**New** thing.\n\n- a\n\n<details><summary>Français</summary>\n\n**Nouveau** truc.\n\n- a\n</details>\n"), {
    version: "1.0.0",
    en: "**New** thing.\n\n- a",
    fr: "**Nouveau** truc.\n\n- a",
  });
  assert.deepEqual(splitNotes("1.0.0", "Only English"), { version: "1.0.0", en: "Only English" });
  assert.deepEqual(splitNotes("1.0.0", null), { version: "1.0.0", en: "" });
});

test("check sends the notes of every skipped version, newest first", async () => {
  const { mod } = setup(
    fakeFetch({
      tag: "v0.4.0",
      list: [
        { tag_name: "v0.4.0", body: "four\n<!-- fr\nquatre\n-->" },
        { tag_name: "v0.5.0-beta", body: "beta", prerelease: true },
        { tag_name: "v0.3.0", body: "current" },
        { tag_name: "v0.3.1", body: "three one" },
        { tag_name: "v0.3.5", body: "draft", draft: true },
      ],
    }),
  );
  const s = (await mod.handle("check", undefined)) as HubUpdateState;
  assert.deepEqual(s.notes, [
    { version: "0.4.0", en: "four", fr: "quatre" },
    { version: "0.3.1", en: "three one" },
  ]);
  assert.deepEqual(s.currentNotes, { version: "0.3.0", en: "current" });
});

test("check falls back to the latest release's notes when the list fails", async () => {
  const { mod } = setup(fakeFetch({ notes: "latest only", list: "error" }));
  const s = (await mod.handle("check", undefined)) as HubUpdateState;
  assert.deepEqual(s.notes, [{ version: "0.4.0", en: "latest only" }]);
});

test("no notes when up to date", async () => {
  const { mod } = setup(fakeFetch({ tag: "v0.3.0", notes: "x" }));
  const s = (await mod.handle("check", undefined)) as HubUpdateState;
  assert.equal(s.available, false);
  assert.equal(s.notes, undefined);
  assert.deepEqual(s.currentNotes, { version: "0.3.0", en: "x" });
});

test("check with no release published", async () => {
  const { mod } = setup(fakeFetch({ status: 404 }));
  const s = (await mod.handle("check", undefined)) as HubUpdateState;
  assert.equal(s.available, false);
  assert.equal(s.latest, undefined);
});

test("install downloads, verifies and launches the new exe", async () => {
  const { mod, launched, until } = setup(fakeFetch({}));
  await mod.handle("check", undefined);
  await mod.handle("install", undefined);
  await until((s) => s.phase === "installing" || s.phase === "error");
  assert.equal(launched.length, 1);
  assert.deepEqual(fs.readFileSync(launched[0]!), EXE);
  mod.stop?.();
});

test("downloading an update removes the installers of earlier ones", async () => {
  const { mod, launched, until } = setup(fakeFetch({}));
  await mod.handle("check", undefined);
  await mod.handle("install", undefined);
  await until((s) => s.phase === "installing" || s.phase === "error");
  const dir = path.dirname(path.dirname(launched[0]!));
  const old = path.join(dir, "0.2.0");
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, "RaidtechEdgeHub.exe"), EXE);
  cleanDownloads(dir, path.basename(path.dirname(launched[0]!)));
  assert.deepEqual(fs.readdirSync(dir), ["0.4.0"], "the one just downloaded stays");
  cleanDownloads(dir);
  assert.deepEqual(fs.readdirSync(dir), []);
  cleanDownloads(path.join(dir, "missing")); // never downloaded anything: no error
  mod.stop?.();
});

test("install refuses a file whose SHA-256 differs", async () => {
  const { mod, launched, until } = setup(fakeFetch({ digest: `sha256:${"0".repeat(64)}` }));
  await mod.handle("install", undefined);
  await until((s) => s.phase === "error");
  assert.equal(launched.length, 0);
  mod.stop?.();
});

test("install refuses a download outside the repository", async () => {
  const { mod, launched, until } = setup(fakeFetch({ url: "https://example.com/RaidtechEdgeHub.exe" }));
  await mod.handle("install", undefined);
  await until((s) => s.phase === "error");
  assert.equal(launched.length, 0);
});

test("install is refused when this copy cannot update itself", async () => {
  const { mod } = setup(fakeFetch({}), false);
  await assert.rejects(Promise.resolve().then(() => mod.handle("install", undefined)), /dev/);
});
