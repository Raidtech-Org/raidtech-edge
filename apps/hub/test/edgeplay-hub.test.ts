import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, mock, test } from "node:test";
import { silentLogger } from "../src/log.ts";
import type { ModuleContext } from "../src/module.ts";
import { createEdgePlay, type Deps } from "../../../modules/edgeplay/hub.ts";
import type { EdgePlayState, Game, Running } from "../../../modules/edgeplay/types.ts";

const dirs: string[] = [];
afterEach(() => {
  mock.timers.reset();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "edgeplay-hub-"));
  dirs.push(d);
  return d;
}

function game(id: string, name: string, extra: Partial<Game> = {}): Game {
  const source = id.startsWith("epic:") ? "epic" : "steam";
  return {
    id,
    source,
    name,
    sizeOnDisk: 1000,
    updatePending: false,
    installDir: `Q:\\nowhere\\steamapps\\common\\${name}`,
    launch: source === "steam" ? `steam://rungameid/${id.slice(6)}` : `com.epicgames.launcher://apps/${id.slice(5)}`,
    art: {},
    ...extra,
  };
}

const GAMES = [
  game("steam:1808500", "Alpha", { lastPlayed: 1000 }),
  game("steam:2", "Beta", { lastPlayed: 5000 }),
  game("steam:3", "Gamma", { steamHidden: true }),
];

interface Rig {
  mod: ReturnType<typeof createEdgePlay>;
  ctx: ModuleContext;
  dir: string;
  events: { event: string; payload: unknown }[];
  calls: string[];
  deps: Partial<Deps>;
  opened: string[];
}

function rig(over: Partial<Deps> & { dir?: string; focus?: "focused" | "closed" | "failed" } = {}): Rig {
  const dir = over.dir ?? tmp();
  const events: Rig["events"] = [];
  const calls: string[] = [];
  const opened: string[] = [];
  const deps: Partial<Deps> = {
    scan: async () => GAMES,
    steamRunning: async () => null,
    watchDirs: () => [],
    now: () => 1_000_000,
    open: (uri) => void opened.push(uri),
    front: {
      focus: async () => {
        calls.push("focus");
        return over.focus ?? "closed";
      },
      snap: async () => void calls.push("snap"),
      raise: async () => void calls.push("raise"),
      running: async () => -1,
      warm: () => {},
      close: () => {},
    },
    ...over,
  };
  delete (deps as { dir?: string }).dir;
  delete (deps as { focus?: string }).focus;
  const mod = createEdgePlay(deps);
  const ctx: ModuleContext = {
    log: silentLogger,
    dir,
    broadcast: (event, payload) => void events.push({ event, payload }),
    clientCount: () => 0,
  };
  return { mod, ctx, dir, events, calls, deps, opened };
}

const flush = () => new Promise<void>((r) => setImmediate(r));

test("state lists the games sorted recent, hidden flags applied", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.deepEqual(s.games.map((g) => g.id), ["steam:2", "steam:1808500", "steam:3"]);
  assert.equal(s.games.find((g) => g.id === "steam:3")!.hidden, true);
  assert.equal(s.sort, "recent");
  assert.equal(s.running, null);
  await r.mod.stop!();
});

test("scan returning nothing gives an empty list, no error", async () => {
  const r = rig({ scan: async () => [] });
  await r.mod.start!(r.ctx);
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.deepEqual(s.games, []);
  await r.mod.stop!();
});

test("scan failing is logged and leaves an empty list", async () => {
  const r = rig({
    scan: async () => {
      throw new Error("boom");
    },
  });
  await r.mod.start!(r.ctx);
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.deepEqual(s.games, []);
  await r.mod.stop!();
});

test("launch of a game with no window snaps, opens its URI, then raises", async () => {
  const r = rig({ focus: "closed" });
  await r.mod.start!(r.ctx);
  const res = await r.mod.handle("launch", { id: "steam:1808500" });
  assert.equal(res, null);
  assert.deepEqual(r.opened, ["steam://rungameid/1808500"]);
  assert.deepEqual(r.calls, ["focus", "snap", "raise"]);
  await r.mod.stop!();
});

test("launch of a game already open focuses it and does not open anything", async () => {
  for (const focus of ["focused", "failed"] as const) {
    const r = rig({ focus });
    await r.mod.start!(r.ctx);
    await r.mod.handle("launch", { id: "steam:1808500" });
    assert.deepEqual(r.opened, []);
    assert.deepEqual(r.calls, ["focus"]);
    await r.mod.stop!();
  }
});

test("launch of an unknown game is refused and opens nothing", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  await assert.rejects(async () => r.mod.handle("launch", { id: "steam:999" }), /no longer installed|plus install/);
  assert.deepEqual(r.opened, []);
  assert.deepEqual(r.calls, []);
  await r.mod.stop!();
});

test("bad payloads and unknown actions are refused", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  await assert.rejects(async () => r.mod.handle("launch", {}), /Invalid request|Requête invalide/);
  await assert.rejects(async () => r.mod.handle("favorite", { id: "steam:2", value: "yes" }), /Invalid request|Requête invalide/);
  await assert.rejects(async () => r.mod.handle("sort", { by: "size" }), /Invalid request|Requête invalide/);
  await assert.rejects(async () => r.mod.handle("nope", {}), /unknown action|action inconnue/);
  await r.mod.stop!();
});

test("favorite is saved to state.json, broadcast, and read back by a new instance", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  const s = (await r.mod.handle("favorite", { id: "steam:2", value: true })) as EdgePlayState;
  assert.equal(s.games.find((g) => g.id === "steam:2")!.favorite, true);
  assert.ok(r.events.some((e) => e.event === "changed"));
  const saved = JSON.parse(fs.readFileSync(path.join(r.dir, "state.json"), "utf8"));
  assert.equal(saved.favorites["steam:2"], true);
  assert.equal(fs.existsSync(path.join(r.dir, "state.json.tmp")), false);
  await r.mod.stop!();

  const again = rig({ dir: r.dir });
  await again.mod.start!(again.ctx);
  const s2 = (await again.mod.handle("state", undefined)) as EdgePlayState;
  assert.equal(s2.games.find((g) => g.id === "steam:2")!.favorite, true);
  await again.mod.stop!();
});

test("hide and sort are saved", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  const h = (await r.mod.handle("hide", { id: "steam:2", value: true })) as EdgePlayState;
  assert.equal(h.games.find((g) => g.id === "steam:2")!.hidden, true);
  const s = (await r.mod.handle("sort", { by: "name" })) as EdgePlayState;
  assert.equal(s.sort, "name");
  assert.deepEqual(s.games.map((g) => g.name), ["Alpha", "Beta", "Gamma"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.dir, "state.json"), "utf8")).sort, "name");
  await r.mod.stop!();
});

test("surprise picks a visible game, or null with none", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  const res = (await r.mod.handle("surprise", undefined)) as { id: string | null };
  assert.ok(res.id === "steam:2" || res.id === "steam:1808500");
  await r.mod.stop!();
  const e = rig({ scan: async () => [] });
  await e.mod.start!(e.ctx);
  assert.deepEqual(await e.mod.handle("surprise", undefined), { id: null });
  await e.mod.stop!();
});

test("a game started from Steam is reported as running after one poll tick", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const r = rig({ steamRunning: async () => "1808500" });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  const running = r.events.filter((e) => e.event === "running");
  assert.deepEqual(running.map((e) => e.payload), [{ id: "steam:1808500", since: 1_000_000 }]);
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.deepEqual(s.running, { id: "steam:1808500", since: 1_000_000 });
  assert.equal(s.games[0]!.id, "steam:1808500"); // the running game comes first
  await r.mod.stop!();
});

test("a running Steam game that is not in the scan is still reported", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const r = rig({ steamRunning: async () => "4242" });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  assert.deepEqual(r.events.find((e) => e.event === "running")!.payload, { id: "steam:4242", since: 1_000_000 });
  await r.mod.stop!();
});

test("an Epic game is found through the window helper when Steam runs nothing", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const seen: string[][] = [];
  const epic = game("epic:Fortnite", "Fortnite", { installDir: "Q:\\nowhere\\Epic\\Fortnite" });
  const r = rig({
    scan: async () => [...GAMES, epic],
    front: {
      focus: async () => "closed",
      snap: async () => {},
      raise: async () => {},
      running: async (d) => {
        seen.push(d);
        return 0;
      },
      warm: () => {},
      close: () => {},
    },
  });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  assert.deepEqual(seen, [["Q:\\nowhere\\Epic\\Fortnite"]]);
  assert.deepEqual(r.events.find((e) => e.event === "running")!.payload, { id: "epic:Fortnite", since: 1_000_000 });
  await r.mod.stop!();
});

test("the window helper is not asked when there are no Epic games", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  let asked = 0;
  const r = rig({
    front: {
      focus: async () => "closed",
      snap: async () => {},
      raise: async () => {},
      running: async () => {
        asked++;
        return -1;
      },
      warm: () => {},
      close: () => {},
    },
  });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  assert.equal(asked, 0);
  await r.mod.stop!();
});

test("a session ending credits playtime and broadcasts running null", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  let now = 1_000_000;
  let running: string | null = "2";
  const r = rig({ now: () => now, steamRunning: async () => running });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  now += 10 * 60_000;
  running = null;
  mock.timers.tick(5000);
  await flush();
  await flush();
  const payloads = r.events.filter((e) => e.event === "running").map((e) => e.payload as Running | null);
  assert.deepEqual(payloads, [{ id: "steam:2", since: 1_000_000 }, null]);
  const saved = JSON.parse(fs.readFileSync(path.join(r.dir, "state.json"), "utf8"));
  assert.equal(saved.sessions["steam:2"].playtimeMin, 10);
  assert.equal(saved.current, undefined);
  await r.mod.stop!();
});

test("a stale session found at start is dropped without playtime", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const dir = tmp();
  fs.writeFileSync(
    path.join(dir, "state.json"),
    JSON.stringify({ sessions: { "steam:2": { lastPlayed: 10, playtimeMin: 7 } }, current: { id: "steam:2", since: 500_000 } }),
  );
  const r = rig({ dir, now: () => 9_000_000 });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(saved.current, undefined);
  assert.deepEqual(saved.sessions["steam:2"], { lastPlayed: 500_000, playtimeMin: 7 });
  assert.deepEqual(r.events.find((e) => e.event === "running")!.payload, null);
  await r.mod.stop!();
});

test("the same game still running at start keeps its session start", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ current: { id: "steam:2", since: 500_000 } }));
  const r = rig({ dir, now: () => 9_000_000, steamRunning: async () => "2" });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.deepEqual(s.running, { id: "steam:2", since: 500_000 });
  assert.equal(r.events.filter((e) => e.event === "running").length, 0);
  await r.mod.stop!();
});

test("polls do not overlap", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  const r = rig({
    steamRunning: async () => {
      calls++;
      await gate;
      return null;
    },
  });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  mock.timers.tick(5000);
  mock.timers.tick(5000);
  await flush();
  assert.equal(calls, 1);
  release();
  await flush();
  await flush();
  mock.timers.tick(5000);
  await flush();
  assert.equal(calls, 2);
  await r.mod.stop!();
});

function fakeRes() {
  const res = {
    status: 0,
    headers: {} as Record<string, string>,
    body: undefined as Buffer | undefined,
    writeHead(s: number, h?: Record<string, string>) {
      res.status = s;
      Object.assign(res.headers, h);
      return res;
    },
    end(b?: Buffer) {
      res.body = b;
    },
  };
  return res;
}

const get = { method: "GET" } as IncomingMessage;

test("art is served only for files the scan found", async () => {
  const r0 = rig();
  const art = path.join(r0.dir, "cover.jpg");
  fs.writeFileSync(art, "JPEGDATA");
  const withArt = [game("steam:2", "Beta", { art: { cover: art } })];
  const r = rig({ dir: r0.dir, scan: async () => withArt });
  await r.mod.start!(r.ctx);
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  const key = createHash("sha1").update(art).digest("hex");
  assert.equal(s.games[0]!.cover, `/m/edgeplay/art/${key}.jpg`);

  const ok = fakeRes();
  assert.equal(await r.mod.http!(`/art/${key}.jpg`, get, ok as unknown as ServerResponse), true);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers["Content-Type"], "image/jpeg");
  assert.equal(ok.headers["Cache-Control"], "max-age=86400");
  assert.equal(ok.body!.toString(), "JPEGDATA");

  for (const bad of ["/art/../../x.jpg", `/art/${"0".repeat(40)}.jpg`, `/art/${key}.png`, "/art/%2e%2e%2fx.jpg"]) {
    const res = fakeRes();
    assert.equal(await r.mod.http!(bad, get, res as unknown as ServerResponse), true, bad);
    assert.equal(res.status, 404, bad);
  }
  assert.equal(await r.mod.http!("/other", get, fakeRes() as unknown as ServerResponse), false);
  await r.mod.stop!();
});

test("refresh rescans and broadcasts changed when the library changed", async () => {
  let list = GAMES;
  const r = rig({ scan: async () => list });
  await r.mod.start!(r.ctx);
  await r.mod.handle("state", undefined);
  const before = r.events.filter((e) => e.event === "changed").length;
  await r.mod.handle("refresh", undefined);
  assert.equal(r.events.filter((e) => e.event === "changed").length, before); // nothing changed
  list = [...GAMES, game("steam:7", "Zeta")];
  const s = (await r.mod.handle("refresh", undefined)) as EdgePlayState;
  assert.equal(s.games.length, 4);
  assert.equal(r.events.filter((e) => e.event === "changed").length, before + 1);
  await r.mod.stop!();
});

test("watched folders trigger a debounced rescan; missing ones are skipped", async () => {
  const watched = tmp();
  let scans = 0;
  const r = rig({
    scan: async () => {
      scans++;
      return GAMES;
    },
    watchDirs: () => [watched, path.join(watched, "missing")],
  });
  await r.mod.start!(r.ctx);
  await r.mod.handle("state", undefined);
  assert.equal(scans, 1);
  fs.writeFileSync(path.join(watched, "appmanifest_1.acf"), "x");
  const deadline = Date.now() + 6000;
  while (scans < 2 && Date.now() < deadline) await new Promise((res) => setTimeout(res, 100));
  assert.equal(scans, 2);
  await r.mod.stop!();
});
