import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createScreenAside } from "../src/screen/aside.ts";
import { createScreenWindows, type OpenWindow, type WindowOp } from "../src/screen/windows.ts";
import { createCockpitSwapModule, type Deps } from "../../../modules/cockpitswap/hub.ts";
import { findSpooner, listsSpooner, readWindowMode, type Fs } from "../../../modules/cockpitswap/spooner.ts";
import type { CockpitState } from "../../../modules/cockpitswap/types.ts";

const EXE = "C:\\Users\\me\\Documents\\Spooner Systems\\bin\\SpoonerSystems.exe";

function fakeFs(files: string[]): Fs {
  const all = new Set(files.map((f) => f.toLowerCase()));
  return {
    exists: (p) => all.has(p.toLowerCase()),
    dirs(dir) {
      const prefix = dir.toLowerCase() + "\\";
      const names = new Set<string>();
      for (const f of files) if (f.toLowerCase().startsWith(prefix)) names.add(f.slice(prefix.length).split("\\")[0]!);
      return [...names].filter((n) => !/\.\w+$/.test(n));
    },
  };
}

test("spooner: found one or two folders down, under a folder of its zip's name", () => {
  const nested = "C:\\Users\\me\\Downloads\\SpoonerSystems-Beta-404f759\\SpoonerSystems-Beta-404f759\\bin\\SpoonerSystems.exe";
  assert.equal(findSpooner(["C:\\Users\\me\\Documents"], fakeFs([EXE])), EXE);
  assert.equal(findSpooner(["C:\\Users\\me\\Documents", "C:\\Users\\me\\Downloads"], fakeFs([nested])), nested);
  // Two folders down only inside a folder named like it: no crawl of the whole disk.
  assert.equal(findSpooner(["C:\\Users\\me\\Documents"], fakeFs(["C:\\Users\\me\\Documents\\Games\\SC\\bin\\SpoonerSystems.exe"])), undefined);
  assert.equal(findSpooner(["C:\\Users\\me\\Documents"], fakeFs([])), undefined);
});

test("spooner: its window setting and the process list", () => {
  const read = (mode: unknown) => () => JSON.stringify({ mode, port: 7820 });
  assert.equal(readWindowMode(EXE, read("edge")), "edge");
  assert.equal(readWindowMode(EXE, read("window")), "window");
  assert.equal(readWindowMode(EXE, read("auto")), "auto");
  assert.equal(readWindowMode(EXE, read("other")), undefined);
  assert.equal(readWindowMode(EXE, () => { throw new Error("no file"); }), undefined);
  assert.equal(listsSpooner('"SpoonerSystems.exe","1234","Console","1","50 000 Ko"\r\n'), true);
  assert.equal(listsSpooner("INFO: No tasks are running which match the specified criteria.\r\n"), false);
});

function setup(over: Partial<Deps> = {}) {
  const aside = createScreenAside();
  const sent: boolean[] = [];
  aside.attach({ setAside: (on) => sent.push(on) });
  let running = false;
  const launched: string[] = [];
  let t = 0;
  const deps: Deps = {
    screen: () => aside.api,
    windows: () => undefined,
    running: async () => running,
    runningPath: async () => undefined,
    find: () => EXE,
    exists: (p) => p === EXE,
    readMode: () => "auto",
    launch: (exe) => {
      launched.push(exe);
      running = true;
    },
    openSite: () => {},
    pick: async () => undefined,
    wait: async (ms) => void (t += ms),
    now: () => t,
    ...over,
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpitswap-"));
  const events: CockpitState[] = [];
  const mod = createCockpitSwapModule(deps);
  mod.start!({ log: { info() {}, warn() {}, error() {}, child() { return this; } } as never, dir, broadcast: (_e, p) => events.push(p as CockpitState), clientCount: () => 1 });
  return { mod, aside, sent, launched, events, dir, setRunning: (on: boolean) => void (running = on) };
}

test("cockpitswap: a tap starts Spooner Systems, waits for it, then steps the window aside", async () => {
  const { mod, aside, sent, launched, dir } = setup();
  try {
    const s = (await mod.handle("swap", undefined)) as CockpitState;
    assert.deepEqual(launched, [EXE]);
    assert.deepEqual(sent, [true]);
    assert.deepEqual(aside.api.state(), { aside: true, owner: "cockpitswap" });
    assert.equal(s.aside, true);
    assert.equal(s.folder, "Spooner Systems");
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "cockpitswap.json"), "utf8")), { exe: EXE });
    // Already running: no second launch.
    aside.api.comeBack("cockpitswap");
    await mod.handle("swap", undefined);
    assert.deepEqual(launched, [EXE]);
  } finally {
    await mod.stop!();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("cockpitswap: refuses without the hub's window, without the app, or with a floating window on an older hub", async () => {
  const none = setup({ screen: () => undefined });
  await assert.rejects(Promise.resolve(none.mod.handle("swap", undefined)), /hub's own window/);
  const missing = setup({ find: () => undefined, exists: () => false });
  await assert.rejects(Promise.resolve(missing.mod.handle("swap", undefined)), /not on this PC/);
  const floating = setup({ readMode: () => "window" });
  await assert.rejects(Promise.resolve(floating.mod.handle("swap", undefined)), /floating window/);
  assert.deepEqual(floating.launched, []);
  for (const s of [none, missing, floating]) fs.rmSync(s.dir, { recursive: true, force: true });
});

test("cockpitswap: its floating window goes to the Xeneon through the hub, and back", async () => {
  const aside = createScreenAside();
  const windows = createScreenWindows(aside.api);
  const ops: string[] = [];
  let looks = 0;
  const other: OpenWindow = { id: "4", title: "Spooner Systems - Browser", app: "Browser", pid: 4, exe: "C:\\browser.exe" };
  const mine: OpenWindow = { id: "5", title: "Spooner Systems", app: "Spooner Systems", pid: 5, exe: EXE.toUpperCase() };
  aside.attach({ setAside() {} });
  windows.attach({
    async windowOp(op: WindowOp, arg?: { window?: string }) {
      if (op !== "list") ops.push(`${op}:${arg?.window ?? ""}`);
      // Its window opens a moment after its process.
      return op === "list" ? (++looks < 3 ? [other] : [other, mine]) : op === "place" ? { ...mine, filled: true, width: 2560, height: 720 } : null;
    },
  });
  const s = setup({ screen: () => aside.api, windows: () => windows.api, readMode: () => "window" });
  try {
    let st = (await s.mod.handle("swap", undefined)) as CockpitState;
    assert.deepEqual(s.launched, [EXE]);
    assert.deepEqual([st.aside, st.placed, st.canPlace], [true, true, true]);
    aside.swiped();
    st = (await s.mod.handle("swap", undefined)) as CockpitState;
    assert.equal(st.aside, true);
    assert.deepEqual(ops, ["place:5"], "still there after a swipe: shown again, not moved again");
    st = (await s.mod.handle("back", undefined)) as CockpitState;
    assert.deepEqual([st.aside, st.placed], [false, false]);
    assert.deepEqual(ops, ["place:5", "back:"]);
  } finally {
    await s.mod.stop!();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test("cockpitswap: its floating window never opens: says so, the hub's window stays", async () => {
  const aside = createScreenAside();
  const windows = createScreenWindows(aside.api);
  aside.attach({ setAside() {} });
  windows.attach({ windowOp: async () => [] });
  const s = setup({ screen: () => aside.api, windows: () => windows.api, readMode: () => "window" });
  try {
    await assert.rejects(Promise.resolve(s.mod.handle("swap", undefined)), /did not open/);
    assert.equal(aside.api.state().aside, false);
  } finally {
    await s.mod.stop!();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test("cockpitswap: gives up when it never starts, and the window stays", async () => {
  const s = setup({ launch: () => {} });
  try {
    await assert.rejects(Promise.resolve(s.mod.handle("swap", undefined)), /did not start/);
    assert.deepEqual(s.sent, []);
    assert.equal(s.aside.api.state().aside, false);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test("cockpitswap: a picked file must be SpoonerSystems.exe", async () => {
  const bad = setup({ pick: async () => "C:\\Windows\\notepad.exe" });
  await assert.rejects(Promise.resolve(bad.mod.handle("browse", undefined)), /not SpoonerSystems\.exe/);
  const cancel = setup({ pick: async () => undefined, find: () => undefined, exists: () => false });
  const st = (await cancel.mod.handle("browse", undefined)) as CockpitState;
  assert.equal(st.found, false);
  for (const s of [bad, cancel]) fs.rmSync(s.dir, { recursive: true, force: true });
});
