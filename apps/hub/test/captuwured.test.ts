// PC side of the Captuwured Edge, against a stand-in for Captuwured on a pipe of its own.
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import net from "node:net";
import { test, type TestContext } from "node:test";
import { createCaptuwured, MAX_PICTURES } from "../../../modules/captuwured/hub.ts";
import { ANSWER_MS, createLink, RETRY_MS } from "../../../modules/captuwured/link.ts";
import { picturePath, type Capture, type CaptuwuredState, type LinkEvent, type LinkState } from "../../../modules/captuwured/types.ts";
import { silentLogger } from "../src/log.ts";

type Json = Record<string, any>;
const messages = JSON.parse(
  fs.readFileSync(new URL("../../../modules/captuwured/messages.json", import.meta.url), "utf8"),
) as { requests: Json[]; answers: Json[]; events: Json[] };

const HELLO = { event: "hello", protocol: 1, version: "0.1.3", hotsample: [2, 3, 4] };
const STATUS = { event: "status", running: true, error: null, game: "Doom", recording: true, seconds: 60 };
const capture = (media: number): Capture => ({
  media,
  kind: "clip",
  game: "Doom",
  taken_at: "2026-12-23 21:04:33",
  duration_ms: 60_000,
  favourite: false,
});

let next = 0;
const pipeName = () => `\\\\.\\pipe\\captuwured-edge-test-${process.pid}-${++next}`;

/** Waits without setTimeout: some tests mock it. */
async function until(what: () => unknown) {
  const end = performance.now() + 5000;
  while (!what()) {
    assert.ok(performance.now() < end, `never: ${what}`);
    await new Promise((r) => setImmediate(r));
  }
}
const settle = async () => {
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
};

/** Captuwured, as far as the pipe shows. `answer` gives the fields of an answer, or undefined to stay silent. */
async function fakeApp(t: TestContext, name: string, answer: (req: Json) => Json | undefined = () => ({ ok: true }), greet: Json[] = [HELLO, STATUS]) {
  const asked: Json[] = [];
  const clients = new Set<net.Socket>();
  const server = net.createServer((s) => {
    clients.add(s);
    s.on("error", () => {});
    s.on("close", () => clients.delete(s));
    let rest = "";
    s.on("data", (d) => {
      const lines = (rest + d).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const req = JSON.parse(line) as Json;
        asked.push(req);
        const a = answer(req);
        if (a) s.write(JSON.stringify({ id: req.id, ...a }) + "\n");
      }
    });
    for (const m of greet) s.write(JSON.stringify(m) + "\n");
  });
  server.listen(name);
  await once(server, "listening");
  const app = {
    asked,
    count: (order: string) => asked.filter((r) => r.do === order).length,
    raw: (text: string | Buffer) => clients.forEach((s) => s.write(text)),
    tell: (m: Json) => app.raw(JSON.stringify(m) + "\n"),
    async quit() {
      const done = once(server, "close");
      server.close();
      clients.forEach((s) => s.destroy());
      await done;
    },
  };
  t.after(() => (server.listening ? app.quit() : undefined));
  return app;
}

function linkTo(t: TestContext, pipe: string) {
  const states: LinkState[] = [];
  const events: LinkEvent[] = [];
  const link = createLink({ pipe, onState: (s) => states.push(s), onEvent: (e) => events.push(e), log: silentLogger });
  t.after(() => link.stop());
  link.start();
  return { link, states, events };
}

function edgeOn(t: TestContext, pipe: string) {
  const sent: [string, any][] = [];
  const edge = createCaptuwured({ pipe });
  void edge.start!({ log: silentLogger, dir: "unused", broadcast: (e, p) => sent.push([e, p]), clientCount: () => 1 });
  t.after(() => edge.stop!());
  const state = () => edge.handle("state", undefined) as Promise<CaptuwuredState>;
  /** [status, body]: 404 when the module leaves the request to the hub. */
  async function get(path: string): Promise<{ status: number; type?: string; body?: string }> {
    let status = 404;
    let type: string | undefined;
    let body: string | undefined;
    const res = {
      writeHead(s: number, h: Json) {
        status = s;
        type = h["content-type"];
      },
      end(b: Buffer) {
        body = b.toString();
      },
    } as unknown as ServerResponse;
    const handled = await edge.http!(path, {} as IncomingMessage, res);
    assert.equal(handled, status === 200);
    return { status, type, body };
  }
  return { edge, sent, state, get };
}

test("link: every message of Captuwured is understood, and every request is one it knows", async (t) => {
  const pipe = pipeName();
  const answers = [...messages.answers];
  const app = await fakeApp(t, pipe, () => {
    const { id: _, ...rest } = answers.shift()!;
    return rest;
  }, []);
  const { link, states, events } = linkTo(t, pipe);
  await until(() => {
    app.raw(messages.events.map((e) => JSON.stringify(e) + "\n").join(""));
    return states.length;
  });
  await settle();
  const told = messages.events.filter((e) => e.event !== "hello");
  assert.deepEqual(events.slice(0, told.length), told);

  const results = [];
  for (const { id: _, ...order } of messages.requests.slice(0, 5))
    results.push(await link.request(order as never).then((a) => a, (e: Error) => e.message));
  assert.deepEqual(app.asked.map(({ id: _, ...r }) => r), messages.requests.slice(0, 5).map(({ id: _, ...r }) => r));
  assert.deepEqual((results[1] as Json).recent, messages.answers[1]!.recent);
  assert.equal((results[2] as Json).jpeg, messages.answers[2]!.jpeg);
  assert.equal(results[3], messages.answers[3]!.error);
});

test("link: lines cut anywhere or stuck together, unknown and broken ones", async (t) => {
  const pipe = pipeName();
  const app = await fakeApp(t, pipe);
  const { events, link } = linkTo(t, pipe);
  await until(() => events.length === 1);
  const line = Buffer.from(JSON.stringify({ event: "failed", message: "déjà en cours" }) + "\n");
  // In the middle of the é.
  const cut = line.indexOf(0xc3) + 1;
  app.raw(line.subarray(0, cut));
  await settle();
  app.raw(line.subarray(cut));
  app.raw('{"event":"library"}\n{"event":"later","x":1}\nnot json\nnull\n{"id":999,"ok":true}\n{"event":"library"}\n');
  await until(() => events.length === 4);
  assert.deepEqual(events.slice(1), [{ event: "failed", message: "déjà en cours" }, { event: "library" }, { event: "library" }]);
  assert.equal(link.state, "open");
});

test("link: a newer version of the link is said, not guessed", async (t) => {
  const pipe = pipeName();
  const app = await fakeApp(t, pipe, undefined, [{ ...HELLO, protocol: 2 }, STATUS]);
  const { link, states, events } = linkTo(t, pipe);
  await until(() => states.length);
  await settle();
  assert.deepEqual(states, ["unsupported"]);
  assert.deepEqual(events, []);
  await assert.rejects(link.request({ do: "clip" }), /Update this Edge|Mets cet Edge/);
  assert.equal(app.asked.length, 0);
});

test("link: Captuwured closed, then started again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pipe = pipeName();
  const first = await fakeApp(t, pipe, () => undefined);
  const { link, states } = linkTo(t, pipe);
  await until(() => link.state === "open");
  const asked = assert.rejects(link.request({ do: "clip" }), /not running|pas lancé/);
  await until(() => first.asked.length);
  await first.quit();
  await asked;
  assert.equal(link.state, "closed");
  await assert.rejects(link.request({ do: "clip" }), /not running|pas lancé/);

  const second = await fakeApp(t, pipe);
  t.mock.timers.tick(RETRY_MS - 1);
  await settle();
  assert.equal(link.state, "closed");
  t.mock.timers.tick(1);
  await until(() => link.state === "open");
  await link.request({ do: "clip" });
  assert.equal(second.asked.length, 1);
  assert.deepEqual(states, ["open", "closed", "open"]);
});

test("link: not there at first, it keeps trying; stopped, it no longer does", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pipe = pipeName();
  const { link, states } = linkTo(t, pipe);
  await settle();
  t.mock.timers.tick(RETRY_MS);
  await settle();
  link.stop();
  let connections = 0;
  const server = net.createServer(() => connections++).listen(pipe);
  await once(server, "listening");
  t.after(() => server.close());
  t.mock.timers.tick(RETRY_MS * 3);
  await settle();
  assert.equal(connections, 0);
  assert.deepEqual(states, []);
});

test("link: an answer that never comes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pipe = pipeName();
  await fakeApp(t, pipe, () => undefined);
  const { link } = linkTo(t, pipe);
  await until(() => link.state === "open");
  const asked = assert.rejects(link.request({ do: "clip" }), /No answer|Pas de réponse/);
  t.mock.timers.tick(ANSWER_MS);
  await asked;
  assert.equal(link.state, "open");
});

test("edge: what it shows, and what it asks", async (t) => {
  const pipe = pipeName();
  const app = await fakeApp(t, pipe, (r) => (r.do === "recent" ? { ok: true, recent: [capture(7)] } : r.do === "clip" ? { ok: false, error: "No buffer running" } : { ok: true }));
  const { edge, sent, state } = edgeOn(t, pipe);
  await until(() => sent.some(([, s]) => s.recent?.length));
  const s = await state();
  assert.deepEqual({ ...s, pictures: "" }, {
    link: "open",
    status: { running: true, error: null, game: "Doom", recording: true, seconds: 60 },
    factors: [2, 3, 4],
    recent: [capture(7)],
    pictures: "",
  });
  assert.match(s.pictures, /^\/m\/captuwured\/[0-9a-f]{32}$/);

  await assert.rejects(async () => edge.handle("clip", undefined), /No buffer running/);
  await edge.handle("screenshot", undefined);
  await edge.handle("recording", { on: false });
  await edge.handle("open", { media: 7 });
  await edge.handle("hotsample", { factor: 3 });
  assert.deepEqual(app.asked.slice(1).map(({ id: _, ...r }) => r), [
    { do: "clip" },
    { do: "screenshot" },
    { do: "recording", on: false },
    { do: "open", media: 7 },
    { do: "hotsample", factor: 3 },
  ]);
  const before = app.asked.length;
  for (const [action, payload] of [["recording", {}], ["recording", { on: "yes" }], ["open", { media: "7" }], ["open", { media: 1.5 }], ["open", null], ["hotsample", null], ["hotsample", { factor: 5 }], ["hotsample", { factor: "2" }], ["delete", { media: 7 }]] as const)
    await assert.rejects(async () => edge.handle(action, payload), `${action} ${JSON.stringify(payload)}`);
  assert.equal(app.asked.length, before);
});

test("edge: a Captuwured from before the enlarged screenshots has none, and one that stays normal is told", async (t) => {
  const pipe = pipeName();
  const { hotsample: _, ...old } = HELLO;
  const app = await fakeApp(t, pipe, () => ({ ok: true, recent: [] }), [old, STATUS]);
  const { edge, sent, state } = edgeOn(t, pipe);
  await until(() => sent.some(([, s]) => s?.status));
  assert.deepEqual((await state()).factors, []);
  await assert.rejects(async () => edge.handle("hotsample", { factor: 2 }));
  assert.equal(app.count("hotsample"), 0);
  app.tell({ event: "not_enlarged" });
  await until(() => sent.some(([e]) => e === "not-enlarged"));
});

test("edge: a capture is told at once, the latest are read once for a burst", async (t) => {
  const pipe = pipeName();
  const app = await fakeApp(t, pipe, () => ({ ok: true, recent: [] }));
  const { sent } = edgeOn(t, pipe);
  await until(() => app.count("recent") === 1);
  app.tell({ event: "saved", ...capture(8) });
  app.tell({ event: "library" });
  app.tell({ event: "library" });
  app.tell({ event: "failed", message: "disk full" });
  await until(() => sent.some(([e]) => e === "failed"));
  assert.deepEqual(sent.filter(([e]) => e !== "changed"), [["saved", capture(8)], ["failed", { message: "disk full" }]]);
  await until(() => app.count("recent") === 2);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(app.count("recent"), 2);
});

test("edge: Captuwured gone, nothing of it stays", async (t) => {
  const pipe = pipeName();
  const app = await fakeApp(t, pipe, () => ({ ok: true, recent: [capture(7)] }));
  const { sent, state } = edgeOn(t, pipe);
  await until(() => sent.some(([, s]) => s.recent?.length));
  const { pictures } = await state();
  await app.quit();
  await until(() => sent.at(-1)![1].link === "closed");
  const s = await state();
  assert.deepEqual([s.status, s.recent], [null, []]);
  assert.notEqual(s.pictures, pictures);
});

test("edge: the pictures, for who has the secret", async (t) => {
  const pipe = pipeName();
  const jpeg = (r: Json) => Buffer.from(`${r.media} ${r.large}`).toString("base64");
  const app = await fakeApp(t, pipe, (r) => (r.do !== "thumb" ? { ok: true, recent: [] } : r.media === 404 ? { ok: false, error: "gone" } : { ok: true, jpeg: jpeg(r) }));
  const { sent, state, get } = edgeOn(t, pipe);
  await until(() => sent.some(([, s]) => s.status));
  const base = (await state()).pictures.replace("/m/captuwured", "");

  const at = "/20261223210433";
  assert.deepEqual(await get(`${base}/thumb/7${at}`), { status: 200, type: "image/jpeg", body: "7 false" });
  assert.deepEqual(await get(`${base}/large/7${at}`), { status: 200, type: "image/jpeg", body: "7 true" });
  assert.equal(app.count("thumb"), 2);
  // Kept.
  await get(`${base}/thumb/7${at}`);
  assert.equal(app.count("thumb"), 2);

  for (const path of [`/${"0".repeat(32)}/thumb/7${at}`, `/thumb/7${at}`, `${base}/thumb/7`, `${base}/thumb/abc${at}`, `${base}/thumb/-7${at}`, `${base}/thumb/7/..`, `${base}/other/7${at}`, base, "/"])
    assert.equal((await get(path)).status, 404, path);
  assert.equal(app.count("thumb"), 2);

  // A failure is not kept.
  assert.equal((await get(`${base}/thumb/404${at}`)).status, 404);
  assert.equal((await get(`${base}/thumb/404${at}`)).status, 404);
  assert.equal(app.count("thumb"), 4);

  // The one used least recently is forgotten.
  for (let i = 1000; i < 1000 + MAX_PICTURES - 1; i++) await get(`${base}/thumb/${i}${at}`);
  const asked = app.count("thumb");
  await get(`${base}/thumb/7${at}`);
  assert.equal(app.count("thumb"), asked);
  await get(`${base}/large/7${at}`);
  assert.equal(app.count("thumb"), asked + 1);
});

test("edge: an id used again (the last capture deleted, then a new one) has its own picture", async (t) => {
  const pipe = pipeName();
  let jpeg = "old";
  const app = await fakeApp(t, pipe, (r) => (r.do === "thumb" ? { ok: true, jpeg: Buffer.from(jpeg).toString("base64") } : { ok: true, recent: [] }));
  const { sent, state, get } = edgeOn(t, pipe);
  await until(() => sent.some(([, s]) => s.status));
  const base = (await state()).pictures.replace("/m/captuwured", "");
  assert.equal((await get(`${base}${picturePath("thumb", capture(7))}`)).body, "old");
  jpeg = "new";
  assert.equal((await get(`${base}${picturePath("thumb", { ...capture(7), taken_at: "2026-12-23 21:09:01" })}`)).body, "new");
  assert.equal(app.count("thumb"), 2);
});

test("edge: Captuwured back, its state and captures are read again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pipe = pipeName();
  const first = await fakeApp(t, pipe, () => ({ ok: true, recent: [capture(7)] }));
  const { sent, state } = edgeOn(t, pipe);
  const tick = async (what: () => unknown) => until(() => (t.mock.timers.tick(200), what()));
  await tick(() => sent.at(-1)?.[1].recent?.length);
  await first.quit();
  await until(() => sent.at(-1)![1].link === "closed");
  await fakeApp(t, pipe, () => ({ ok: true, recent: [capture(8)] }), [HELLO, { ...STATUS, game: "Quake" }]);
  await tick(() => sent.at(-1)![1].recent?.length);
  const s = await state();
  assert.deepEqual([s.link, s.status!.game, s.recent], ["open", "Quake", [capture(8)]]);
});
