import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { createShim } from "../../../modules/jellyfin-mpv/hub.ts";
import { toCommands } from "../../../modules/jellyfin-mpv/ipc.ts";
import { addLine, PIPE, readPipe, removeLine, setLink } from "../../../modules/jellyfin-mpv/shim.ts";
import type { ShimState } from "../../../modules/jellyfin-mpv/types.ts";
// @ts-expect-error a plain script, shared with the demos
import { startFakeShim } from "../../../tools/demos/fakes/jellyfin-server.mjs";
import { silentLogger } from "../src/log.ts";

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups) await c();
});
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mpvshim-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const wait = async (what: string, ok: () => Promise<boolean>) => {
  const end = Date.now() + 5000;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`never: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

test("mpv.conf: our line goes first, out of any profile, and comes out without a trace", () => {
  const conf = "# mine\r\nglsl-shaders=~~/a.glsl\r\n\r\n[anime]\r\nspeed=1.1\r\n";
  const linked = addLine(conf);
  assert.equal(readPipe(linked), PIPE);
  assert.ok(linked.indexOf("input-ipc-server") < linked.indexOf("[anime]"));
  assert.equal(removeLine(linked), conf);
  assert.equal(removeLine(addLine("")), "");
  assert.equal(readPipe('input-ipc-server="\\\\.\\pipe\\other" # note'), "\\\\.\\pipe\\other");
  assert.equal(readPipe("#input-ipc-server=no\n[p]\ninput-ipc-server=inside"), undefined);
});

test("mpv.conf: the first change keeps a copy; a link already there is used and never touched", () => {
  const dir = temp();
  const file = path.join(dir, "mpv.conf");
  fs.writeFileSync(file, "volume=80\n");
  setLink(dir, true);
  assert.equal(readPipe(fs.readFileSync(file, "utf8")), PIPE);
  assert.equal(fs.readFileSync(`${file}.raidtech-backup`, "utf8"), "volume=80\n");
  setLink(dir, false);
  assert.equal(fs.readFileSync(file, "utf8"), "volume=80\n");
  fs.writeFileSync(file, "input-ipc-server=mine\n");
  setLink(dir, true);
  setLink(dir, false);
  assert.equal(fs.readFileSync(file, "utf8"), "input-ipc-server=mine\n");
});

test("only the tweaks on the list reach mpv, within bounds", () => {
  assert.deepEqual(toCommands("speed", 99), [["set_property", "speed", 4]]);
  assert.deepEqual(toCommands("sub-delay", -300), [["set_property", "sub-delay", -0.3]]);
  assert.equal(toCommands("speed", "1; run calc"), undefined);
  assert.equal(toCommands("chapter", 1.5), undefined);
  assert.equal(toCommands("run" as never, ["calc"]), undefined);
  assert.equal(toCommands("toString" as never, 1), undefined);
});

test("closed, started, shown, closed", async () => {
  const dir = temp();
  let shim: { said: string[]; close(): Promise<void> } | undefined;
  const started: string[] = [];
  const m = createShim({
    dir,
    findExe: async () => "X:\\run.exe",
    startExe: async (exe) => {
      started.push(exe);
      shim = await startFakeShim(dir);
    },
  });
  await m.start!({ dir, log: silentLogger, clientCount: () => 1, broadcast: () => {} } as never);
  cleanups.push(() => m.stop?.(), () => shim?.close());
  const ask = (action: string, payload?: unknown) => m.handle!(action, payload) as Promise<ShimState>;
  await wait("found", async () => (await ask("state")).installed);
  assert.equal((await ask("state")).phase, "stopped");
  await assert.rejects(ask("show"), /does not answer/);
  assert.equal((await ask("start")).phase, "starting");
  await wait("running", async () => (await ask("state")).phase === "running");
  await ask("start");
  assert.equal(started.length, 1);
  assert.equal((await ask("state")).deviceId, "fake-shim-device");
  await ask("show");
  await ask("stop");
  assert.deepEqual(shim!.said, ["SHOW", "STOP"]);
});

test("the direct link: mpv's settings read and changed", { skip: process.platform !== "win32" }, async () => {
  const dir = temp();
  const shim = await startFakeShim(dir);
  const pipe = `\\\\.\\pipe\\raidtech-test-${process.pid}`;
  fs.writeFileSync(path.join(dir, "mpv.conf"), `input-ipc-server=${pipe}\n`);
  const props: Record<string, unknown> = { speed: 1, "sub-delay": 0, width: 1920, height: 1080, "chapter-list": [{ title: "Opening", time: 0 }, { time: 90 }] };
  const sockets = new Set<net.Socket>();
  const server = net.createServer((s) => {
    sockets.add(s);
    s.on("error", () => {});
    s.on("data", (d) => {
      for (const l of d.toString().split("\n").filter(Boolean)) {
        const { command, request_id } = JSON.parse(l) as { command: unknown[]; request_id: number };
        const name = String(command[0] === "observe_property" ? command[2] : command[1]);
        if (command[0] === "set_property") props[name] = command[2];
        s.write(`${JSON.stringify({ request_id, error: "success" })}\n`);
        if (name in props) s.write(`${JSON.stringify({ event: "property-change", name, data: props[name] })}\n`);
      }
    });
  });
  await new Promise<void>((ok) => server.listen(pipe, ok));
  const m = createShim({ dir, findExe: async () => undefined });
  await m.start!({ dir, log: silentLogger, clientCount: () => 1, broadcast: () => {} } as never);
  cleanups.push(() => m.stop?.(), () => shim.close(), () => sockets.forEach((s) => s.destroy()), () => server.close());
  const ask = (action: string, payload?: unknown) => m.handle!(action, payload) as Promise<ShimState>;
  await wait("linked", async () => (await ask("state")).mpv?.chapters.length === 2);
  assert.equal((await ask("state")).ours, false);
  await ask("mpv", { action: "speed", value: 1.5 });
  await wait("speed", async () => (await ask("state")).mpv?.speed === 1.5);
  assert.equal(props.speed, 1.5);
  await assert.rejects(ask("mpv", { action: "quit" }));
  // mpv closes: said, and found again later.
  sockets.forEach((s) => s.destroy());
  await wait("unlinked", async () => (await ask("state")).link === "waiting");
});
