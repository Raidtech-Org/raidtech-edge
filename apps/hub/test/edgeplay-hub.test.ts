import assert from "node:assert/strict";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, afterEach, mock, test } from "node:test";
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

/** Real install folders: a launch checks the game is still installed. */
const INSTALLED = fs.mkdtempSync(path.join(os.tmpdir(), "edgeplay-games-"));
after(() => fs.rmSync(INSTALLED, { recursive: true, force: true }));

function game(id: string, name: string, extra: Partial<Game> = {}): Game {
  const source = id.startsWith("epic:") ? "epic" : "steam";
  const installDir = path.join(INSTALLED, name);
  fs.mkdirSync(installDir, { recursive: true });
  return {
    id,
    source,
    name,
    sizeOnDisk: 1000,
    updatePending: false,
    installDir,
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
      running: async () => -1,
      warm: () => {},
      close: () => {},
    },
    raiser: {
      snap: async () => void calls.push("snap"),
      raise: async () => void calls.push("raise"),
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

test("options sets view and animations", async () => {
  const r = rig();
  await r.mod.start!(r.ctx);
  const fresh = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.equal(fresh.view, "featured");
  assert.equal(fresh.animations, true);

  const file = () => JSON.parse(fs.readFileSync(path.join(r.dir, "state.json"), "utf8"));
  const v = (await r.mod.handle("options", { view: "list" })) as EdgePlayState;
  assert.equal(v.view, "list");
  assert.equal(v.animations, true);
  const ev = r.events.filter((e) => e.event === "changed").at(-1)!;
  assert.equal((ev.payload as EdgePlayState).view, "list");
  assert.equal(file().view, "list");

  const a = (await r.mod.handle("options", { animations: false })) as EdgePlayState;
  assert.equal(a.view, "list");
  assert.equal(a.animations, false);
  assert.equal(file().animations, false);

  assert.equal(a.consoleKeys, false);
  const k = (await r.mod.handle("options", { consoleKeys: true })) as EdgePlayState;
  assert.equal(k.consoleKeys, true);
  assert.equal(k.animations, false);
  assert.equal(file().consoleKeys, true);

  for (const bad of [{ view: "nope" }, { animations: 1 }, {}, null, { view: "grid", animations: "no" }, { consoleKeys: "on" }]) {
    await assert.rejects(async () => r.mod.handle("options", bad), /Invalid request|Requête invalide/);
  }
  assert.equal(((await r.mod.handle("state", undefined)) as EdgePlayState).view, "list"); // refused: nothing changed
  await r.mod.stop!();

  const again = rig({ dir: r.dir });
  await again.mod.start!(again.ctx);
  const s2 = (await again.mod.handle("state", undefined)) as EdgePlayState;
  assert.equal(s2.view, "list");
  assert.equal(s2.animations, false);
  assert.equal(s2.consoleKeys, true);
  await again.mod.stop!();
});

test("an old state.json without view and animations loads with defaults", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ favorites: {}, hidden: {}, sort: "name", sessions: {} }));
  const r = rig({ dir });
  await r.mod.start!(r.ctx);
  const s = (await r.mod.handle("state", undefined)) as EdgePlayState;
  assert.equal(s.view, "featured");
  assert.equal(s.animations, true);
  assert.equal(s.sort, "name");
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
      running: async (d) => {
        seen.push(d);
        return d.indexOf("Q:\\nowhere\\Epic\\Fortnite");
      },
      warm: () => {},
      close: () => {},
    },
  });
  await r.mod.start!(r.ctx);
  mock.timers.tick(5000);
  await flush();
  await flush();
  assert.deepEqual(seen[0], [GAMES[0]!.installDir, GAMES[1]!.installDir, "Q:\\nowhere\\Epic\\Fortnite"]);
  assert.deepEqual(r.events.find((e) => e.event === "running")!.payload, { id: "epic:Fortnite", since: 1_000_000 });
  await r.mod.stop!();
});

test("a Steam game Steam does not report (started from its exe) is found by its folder", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const r = rig({
    front: {
      focus: async () => "closed",
      running: async (d) => d.indexOf(GAMES[0]!.installDir),
      ...noop,
    },
  });
  await r.mod.start!(r.ctx);
  for (let i = 0; i < 5; i++) await flush();
  // Right after the start's scan, without waiting for a poll tick.
  assert.deepEqual(r.events.find((e) => e.event === "running")?.payload, { id: "steam:1808500", since: 1_000_000 });
  await r.mod.stop!();
});

test("Play on a game already running brings it to the front and shows it as running at once", async () => {
  let up = false;
  const r = rig({
    focus: "focused",
    front: {
      focus: async () => ((up = true), "focused"),
      running: async (d) => (up ? d.indexOf(GAMES[1]!.installDir) : -1),
      ...noop,
    },
  });
  await r.mod.start!(r.ctx);
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(r.events.filter((e) => e.event === "running").length, 0);
  await r.mod.handle("launch", { id: "steam:2" });
  for (let i = 0; i < 5; i++) await flush();
  assert.deepEqual(r.opened, []);
  assert.deepEqual(r.events.find((e) => e.event === "running")?.payload, { id: "steam:2", since: 1_000_000 });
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

/** One poll tick, with time for the detection's awaits to settle. */
async function pollTick() {
  mock.timers.tick(5000);
  for (let i = 0; i < 5; i++) await flush();
}

/** Like front.ps1: one command at a time, in order. */
function queue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn);
    tail = p.catch(() => {});
    return p;
  };
}

const noop = { warm: () => {}, close: () => {} };

test("a game started by a program (Battle.net, Riot, GOG...) is run, not opened as a URI", async () => {
  const ran: unknown[] = [];
  const ow = game("battlenet:prometheus", "Overwatch", { source: "battlenet", launch: undefined, exec: { file: "C:\\OW\\Overwatch Launcher.exe", args: ["--productcode=pro"] } });
  const r = rig({ scan: async () => [...GAMES, ow], run: (e) => void ran.push(e) });
  await r.mod.start!(r.ctx);
  await r.mod.handle("launch", { id: "battlenet:prometheus" });
  assert.deepEqual(ran, [ow.exec]);
  assert.deepEqual(r.opened, []);
  assert.deepEqual(r.calls, ["focus", "snap", "raise"]);
  await r.mod.stop!();
});

test("launch of a game uninstalled since the list was sent is refused and starts a rescan", async () => {
  const removed = game("steam:9", "Removed");
  fs.rmSync(removed.installDir, { recursive: true });
  let scans = 0;
  const r = rig({
    scan: async () => {
      scans++;
      return [...GAMES, removed];
    },
  });
  await r.mod.start!(r.ctx);
  await r.mod.handle("state", undefined);
  assert.equal(scans, 1);
  await assert.rejects(async () => r.mod.handle("launch", { id: "steam:9" }), /no longer installed|plus install/);
  assert.deepEqual(r.opened, []);
  assert.deepEqual(r.calls, []);
  await flush();
  assert.equal(scans, 2);
  await r.mod.stop!();
});

test("a launch's raise that never ends does not hold up the next focus or the running poll", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const frontQ = queue();
  const raiseQ = queue();
  let focusCalls = 0;
  const epic = game("epic:Fortnite", "Fortnite");
  const r = rig({
    scan: async () => [...GAMES, epic],
    front: {
      focus: () => frontQ(async () => (++focusCalls === 1 ? "closed" : "focused")),
      running: (d) => frontQ(async () => d.indexOf(epic.installDir)),
      ...noop,
    },
    raiser: {
      snap: () => raiseQ(async () => {}),
      raise: () => raiseQ(() => new Promise<void>(() => {})), // the game's window never shows up
      ...noop,
    },
  });
  await r.mod.start!(r.ctx);
  await r.mod.handle("launch", { id: "epic:Fortnite" });
  const second = await Promise.race([
    Promise.resolve(r.mod.handle("launch", { id: "epic:Fortnite" })).then(() => "done"),
    new Promise((res) => setTimeout(() => res("blocked"), 500)),
  ]);
  assert.equal(second, "done");
  assert.equal(focusCalls, 2);
  assert.equal(r.opened.length, 1); // the second Play brought it to the front, never started it twice
  await pollTick();
  assert.deepEqual(r.events.find((e) => e.event === "running")?.payload, { id: "epic:Fortnite", since: 1_000_000 });
  await r.mod.stop!();
});

test("a failed running check skips the tick: the session and its start stay", async () => {
  for (const failing of ["steam", "front"] as const) {
    mock.timers.enable({ apis: ["setInterval"] });
    let now = 1_000_000;
    let fail = false;
    const epic = game("epic:Fortnite", "Fortnite");
    const r = rig({
      scan: async () => [...GAMES, epic],
      now: () => now,
      // A Steam game when Steam's check is the one failing, an Epic game for the window helper.
      steamRunning: async () => {
        if (failing === "front") return null;
        if (fail) throw new Error("reg.exe timed out");
        return "2";
      },
      front: {
        focus: async () => "closed",
        running: async (d) => {
          if (failing === "steam") return -1;
          if (fail) throw new Error("front helper timeout");
          return d.indexOf(epic.installDir);
        },
        ...noop,
      },
    });
    await r.mod.start!(r.ctx);
    await pollTick();
    const session = { id: failing === "steam" ? "steam:2" : "epic:Fortnite", since: 1_000_000 };
    assert.deepEqual(r.events.filter((e) => e.event === "running").map((e) => e.payload), [session], failing);
    const file = fs.readFileSync(path.join(r.dir, "state.json"), "utf8");
    const count = r.events.length;

    fail = true;
    now += 60_000;
    await pollTick();
    assert.equal(r.events.length, count, failing); // no broadcast
    assert.equal(fs.readFileSync(path.join(r.dir, "state.json"), "utf8"), file, failing);

    fail = false;
    now += 60_000;
    await pollTick();
    assert.equal(r.events.length, count, failing);
    assert.deepEqual(((await r.mod.handle("state", undefined)) as EdgePlayState).running, session, failing);
    await r.mod.stop!();
    mock.timers.reset();
  }
});

test("a tool or hidden game Steam reports as running is ignored: the folder check finds the real game", async () => {
  const tool = game("steam:993090", "Lossless Scaling", { tool: true });
  const epic = game("epic:Fortnite", "Fortnite");
  for (const appid of ["993090", "3"]) {
    mock.timers.enable({ apis: ["setInterval"] });
    const seen: string[][] = [];
    const r = rig({
      scan: async () => [...GAMES, tool, epic],
      steamRunning: async () => appid,
      front: {
        focus: async () => "closed",
        running: async (d) => {
          seen.push(d);
          return d.indexOf(GAMES[1]!.installDir); // Beta runs
        },
        ...noop,
      },
    });
    await r.mod.start!(r.ctx);
    await pollTick();
    // Visible games only (Gamma is hidden in Steam, the tool is hidden by default), Steam and Epic alike.
    assert.deepEqual(seen, [[GAMES[0]!.installDir, GAMES[1]!.installDir, epic.installDir]], appid);
    assert.deepEqual(r.events.find((e) => e.event === "running")?.payload, { id: "steam:2", since: 1_000_000 }, appid);
    await r.mod.stop!();
    mock.timers.reset();
  }
});

test("a tool running alone is not a session", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const r = rig({
    scan: async () => [...GAMES, game("steam:993090", "Lossless Scaling", { tool: true })],
    steamRunning: async () => "993090",
  });
  await r.mod.start!(r.ctx);
  await pollTick();
  assert.equal(r.events.filter((e) => e.event === "running").length, 0);
  assert.equal(((await r.mod.handle("state", undefined)) as EdgePlayState).running, null);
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
  const key = /^\/m\/edgeplay\/art\/([a-f0-9]{40})\.jpg$/.exec(s.games[0]!.cover!)![1]!;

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

test("art replaced in place gets a new url, so the Edge does not keep the old cover", async () => {
  const dir = tmp();
  const art = path.join(dir, "cover.jpg");
  fs.writeFileSync(art, "OLD");
  fs.utimesSync(art, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
  const r = rig({ dir, scan: async () => [game("steam:2", "Beta", { art: { cover: art } })] });
  await r.mod.start!(r.ctx);
  const before = ((await r.mod.handle("state", undefined)) as EdgePlayState).games[0]!.cover!;
  assert.equal(((await r.mod.handle("state", undefined)) as EdgePlayState).games[0]!.cover, before); // stable
  fs.writeFileSync(art, "NEW");
  fs.utimesSync(art, new Date(1_700_000_100_000), new Date(1_700_000_100_000));
  const next = ((await r.mod.handle("refresh", undefined)) as EdgePlayState).games[0]!.cover!;
  assert.notEqual(next, before);
  const res = fakeRes();
  await r.mod.http!(next.slice("/m/edgeplay".length), get, res as unknown as ServerResponse);
  assert.equal(res.status, 200);
  assert.equal(res.body!.toString(), "NEW");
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
