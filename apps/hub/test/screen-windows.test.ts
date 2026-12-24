import assert from "node:assert/strict";
import { test } from "node:test";
import { createScreenAside } from "../src/screen/aside.ts";
import { createScreenWindows, type PlacedWindow, type WindowOp } from "../src/screen/windows.ts";

const win = (id: string, more: Partial<PlacedWindow> = {}): PlacedWindow => ({ id, title: `Window ${id}`, app: `App ${id}`, pid: 1, filled: true, width: 2560, height: 720, ...more });

function setup() {
  const aside = createScreenAside();
  aside.attach({ setAside() {} });
  const windows = createScreenWindows(aside.api);
  const ops: string[] = [];
  const events: string[] = [];
  let fail: string | undefined;
  const target = {
    async windowOp(op: WindowOp, arg?: { window?: string; text?: string }) {
      ops.push([op, arg?.window ?? arg?.text].filter((x) => x !== undefined).join(":"));
      await new Promise((r) => setTimeout(r, 1));
      if (fail && (op === "place" || op === "back")) throw new Error(fail);
      return op === "place" ? win(arg!.window!) : op === "list" ? [win("1"), win("2")] : null;
    },
  };
  windows.api.onChange((s, reason, error) => events.push([reason, s.owner, s.window?.id, error].filter(Boolean).join(" ")));
  return { aside, windows, api: windows.api, ops, events, target, fail: (code?: string) => void (fail = code) };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test("windows: nothing without the hub's own window", async () => {
  const { api } = setup();
  assert.equal(api.available(), false);
  await assert.rejects(api.list(), /not in iCUE/);
  await assert.rejects(api.send("a", "1"), /not in iCUE/);
  assert.equal(api.show("a"), false);
});

test("windows: sent, the hub steps aside; a swipe leaves it there, show returns to it, giveBack ends it", async () => {
  const { aside, windows, api, ops, events, target } = setup();
  windows.attach(target);
  assert.equal((await api.list()).length, 2);
  await api.send("a", "1");
  assert.deepEqual(aside.api.state(), { aside: true, owner: "a" });
  aside.swiped();
  assert.equal(api.state().window?.id, "1", "still there, under the hub's window");
  assert.equal(api.show("b"), false, "not another module's");
  assert.equal(api.show("a"), true);
  assert.equal(aside.api.state().aside, true);
  await api.giveBack("b");
  assert.equal(api.state().window?.id, "1", "another module cannot give it back");
  await api.giveBack("a");
  assert.deepEqual(api.state(), {});
  assert.equal(aside.api.state().aside, false);
  assert.deepEqual(ops, ["list", "place:1", "back"]);
  assert.deepEqual(events, ["sent a 1", "back"]);
});

test("windows: two quick taps run one after the other, the last one stays", async () => {
  const { windows, api, ops, target } = setup();
  windows.attach(target);
  await Promise.all([api.send("a", "1"), api.send("a", "2")]);
  assert.deepEqual(ops, ["place:1", "place:2"]);
  assert.equal(api.state().window?.id, "2");
});

test("windows: a refusal says why and leaves the hub's window where it is", async () => {
  const { aside, windows, api, ops, target, fail } = setup();
  windows.attach(target);
  fail("elevated");
  await assert.rejects(api.send("a", "1"), /administrator/);
  fail("hung");
  await assert.rejects(api.send("a", "1"), /not responding/);
  fail("anything");
  await assert.rejects(api.send("a", "1"), /could not be moved/);
  assert.equal(aside.api.state().aside, false);
  assert.deepEqual(api.state(), {});
  ops.length = 0;
  await assert.rejects(api.send("a", "1; calc"), /no longer open/);
  assert.deepEqual(ops, [], "an id that is no window handle never reaches the helper");
});

test("windows: it leaves by itself (closed, minimized), the helper restarts or stops: the hub's window comes back", async () => {
  const { aside, windows, api, events, target } = setup();
  windows.attach(target);
  const ends: [string, () => void][] = [
    ["closed", () => windows.event({ event: "gone", reason: "closed" })],
    ["minimized", () => windows.event({ event: "gone", reason: "minimized" })],
    ["screen", () => windows.restarted()],
    ["screen", () => windows.attach(undefined)],
  ];
  for (const [reason, end] of ends) {
    await api.send("a", "1");
    events.length = 0;
    end();
    assert.deepEqual(events, [reason]);
    assert.equal(aside.api.state().aside, false);
    assert.deepEqual(api.state(), {});
  }
  assert.equal(api.available(), false);
});

test("windows: its taskbar button brings it forward again", async () => {
  const { aside, windows, api, target } = setup();
  windows.attach(target);
  await api.send("a", "1");
  aside.swiped();
  windows.event({ event: "wanted" });
  assert.deepEqual(aside.api.state(), { aside: true, owner: "a" });
});

test("windows: another module takes the Xeneon: the placed window goes back", async () => {
  const { aside, windows, api, ops, target } = setup();
  windows.attach(target);
  await api.send("a", "1");
  aside.api.stepAside("cockpitswap");
  await settle();
  assert.deepEqual(ops, ["place:1", "back"]);
  assert.deepEqual(api.state(), {});
  assert.deepEqual(aside.api.state(), { aside: true, owner: "cockpitswap" }, "and the other one keeps the screen");
});

test("windows: drag and drop belongs to who turned it on, survives a restart, and says why one was refused", async () => {
  const { aside, windows, api, ops, events, target } = setup();
  api.setDrop("a", true); // before the helper is there
  windows.attach(target);
  windows.restarted();
  assert.deepEqual(ops, ["drop:Drop here to fill the Xeneon", "drop:Drop here to fill the Xeneon"]);
  windows.event({ event: "dropped", window: win("7") });
  assert.equal(api.state().owner, "a");
  assert.equal(aside.api.state().aside, true);
  windows.event({ event: "drop-failed", error: "elevated" });
  assert.match(ops.at(-1)!, /^say:.*administrator/);
  assert.match(events.at(-1)!, /^drop-failed a 7 .*administrator/);
  api.setDrop("b", false);
  assert.match(ops.at(-1)!, /^say:/, "another module does not turn it off");
  api.setDrop("a", false);
  assert.equal(ops.at(-1), "drop:");
  windows.event({ event: "dropped", window: win("8") });
  await settle();
  assert.equal(ops.at(-1), "back", "one dropped as it was turned off goes back");
});

test("windows: a module's listener that throws never breaks the others", async () => {
  const { windows, api, target } = setup();
  windows.attach(target);
  let told = 0;
  api.onChange(() => { throw new Error("no"); });
  const off = api.onChange(() => told++);
  await api.send("a", "1");
  off();
  await api.giveBack("a");
  assert.equal(told, 1);
});