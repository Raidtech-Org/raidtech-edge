import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createScreenAside } from "../src/screen/aside.ts";
import { createScreenWindows, type OpenWindow, type WindowOp } from "../src/screen/windows.ts";
import { createWindowEdgeModule } from "../../../modules/window-edge/hub.ts";
import type { WindowItem, WindowState } from "../../../modules/window-edge/types.ts";

const png = Buffer.from("not really a picture").toString("base64");
const open: OpenWindow[] = [
  { id: "11", title: "Night drive - Atlas", app: "Atlas", pid: 1, exe: "C:\\Users\\me\\Atlas\\atlas.exe", icon: png },
  { id: "12", title: "Fan Control", app: "Fan Control", pid: 2, elevated: true },
  { id: "13", title: "Paper Notes", app: "Paper Notes", pid: 3, icon: png, minimized: true },
];

function setup(attached = true, dir = fs.mkdtempSync(path.join(os.tmpdir(), "window-edge-"))) {
  const aside = createScreenAside();
  const windows = createScreenWindows(aside.api);
  const ops: string[] = [];
  const target = {
    async windowOp(op: WindowOp, arg?: { window?: string; text?: string }) {
      ops.push(arg?.window ? `${op}:${arg.window}` : op === "drop" ? `drop:${arg?.text ? "on" : "off"}` : op);
      const w = open.find((o) => o.id === arg?.window);
      if (op === "place" && w?.elevated) throw new Error("elevated");
      return op === "list" ? open : op === "place" ? { ...w, filled: true, width: 2560, height: 720 } : null;
    },
  };
  const attach = () => {
    aside.attach({ setAside() {} });
    windows.attach(target);
  };
  if (attached) attach();
  const events: WindowState[] = [];
  const mod = createWindowEdgeModule({ windows: () => windows.api, screen: () => aside.api });
  mod.start!({ log: { info() {}, warn() {}, error() {}, child() { return this; } } as never, dir, broadcast: (_e, p) => events.push(p as WindowState), clientCount: () => 1 });
  return { mod, aside, windows, ops, events, dir, attach };
}

test("window-edge: the list never carries a program's path; icons are served once by the hub", async () => {
  const { mod, dir } = setup();
  try {
    const list = (await mod.handle("list", undefined)) as WindowItem[];
    assert.deepEqual(list.map((w) => w.id), ["11", "12", "13"]);
    assert.ok(!JSON.stringify(list).includes("atlas.exe") && !JSON.stringify(list).includes(png));
    assert.equal(list[1]!.elevated, true);
    assert.equal(list[2]!.minimized, true);
    assert.equal(list[0]!.icon, list[2]!.icon, "the same picture, one address");
    const sub = list[0]!.icon!.replace("/m/window-edge", "");
    let body: Buffer | undefined;
    const res = { writeHead() {}, end: (b: Buffer) => void (body = b) };
    assert.equal(mod.http!(sub, {} as never, res as never), true);
    assert.equal(body?.toString("base64"), png);
    assert.equal(mod.http!("/icon/../../x.png", {} as never, res as never), false);
  } finally {
    await mod.stop!();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("window-edge: send, swipe, show, back", async () => {
  const { mod, aside, events, dir } = setup();
  try {
    let s = (await mod.handle("send", { id: "11" })) as WindowState;
    assert.equal(s.window?.app, "Atlas");
    assert.equal(s.showing, true);
    aside.swiped();
    assert.equal(events.at(-1)!.showing, false);
    assert.equal(events.at(-1)!.window?.id, "11");
    assert.deepEqual(((await mod.handle("list", undefined)) as WindowItem[]).map((w) => w.id), ["12", "13"], "the one there is not listed twice");
    s = (await mod.handle("show", undefined)) as WindowState;
    assert.equal(s.showing, true);
    s = (await mod.handle("back", undefined)) as WindowState;
    assert.equal(s.window, undefined);
    await assert.rejects(async () => mod.handle("show", undefined), /no longer on the Xeneon/);
    await assert.rejects(async () => mod.handle("send", { id: "12" }), /administrator/);
    await assert.rejects(async () => mod.handle("send", {}), /no longer open/);
    await assert.rejects(async () => mod.handle("format-disk", undefined), /unknown action/);
  } finally {
    await mod.stop!();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("window-edge: drag and drop is on by default, and the choice is kept", async () => {
  const a = setup();
  assert.deepEqual(a.ops, ["drop:on"]);
  assert.equal(((await a.mod.handle("set-drop", { on: false })) as WindowState).drop, false);
  assert.equal(a.ops.at(-1), "drop:off");
  await a.mod.stop!();
  const b = setup(true, a.dir);
  try {
    assert.deepEqual(b.ops, []);
    assert.equal(((await b.mod.handle("state", undefined)) as WindowState).drop, false);
  } finally {
    await b.mod.stop!();
    fs.rmSync(a.dir, { recursive: true, force: true });
  }
});

test("window-edge: in iCUE or on an older hub it says what it needs; turned off, it gives the window back", async () => {
  const none = setup(false);
  assert.equal(((await none.mod.handle("state", undefined)) as WindowState).available, false);
  await assert.rejects(async () => none.mod.handle("list", undefined), /not in iCUE/);
  await none.mod.stop!();
  const old = createWindowEdgeModule({ windows: () => undefined, screen: () => undefined });
  old.start!({ log: {} as never, dir: none.dir, broadcast() {}, clientCount: () => 1 });
  assert.equal(((await old.handle("state", undefined)) as WindowState).available, false);
  await old.stop!();
  const on = setup();
  await on.mod.handle("send", { id: "13" });
  await on.mod.stop!();
  assert.deepEqual(on.ops.slice(-2), ["drop:off", "back"]);
  assert.equal(on.aside.api.state().aside, false);
  for (const s of [none, on]) fs.rmSync(s.dir, { recursive: true, force: true });
});