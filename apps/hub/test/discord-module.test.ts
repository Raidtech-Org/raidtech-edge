// EdgeCord's PC side against a made-up Discord: a pipe of our own that speaks the RPC (the real client is never reached).
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type { DiscordDm, DiscordMessage, DiscordState } from "@raidtech/protocol";
import { createSaver } from "../src/modules/discord/files.ts";
import { createDiscordModule } from "../src/modules/discord/index.ts";
import { FrameDecoder, OP, encodeFrame } from "../src/modules/discord/ipc.ts";
import { DiscordKeyboard } from "../src/modules/discord/keys.ts";
import { CORE_SCOPES, SCOPES } from "../src/modules/discord/state.ts";

const id = (n: number) => String(100000000000000000n + BigInt(n));
const user = (n: number, name: string) => ({ id: id(n), username: name });
const SELF = user(1, "me");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 4000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) if (await ok()) return;
  assert.fail(`never happened: ${what}`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "edgecord-"));
const realConnect = net.connect;
const realFetch = globalThis.fetch;
let address = "";
let seq = 0;
before(() => {
  (net as { connect: unknown }).connect = () => (realConnect as (p: string) => net.Socket)(address);
});
after(() => {
  (net as { connect: unknown }).connect = realConnect;
  globalThis.fetch = realFetch;
  fs.rmSync(root, { recursive: true, force: true });
});

class Refused extends Error {
  code: number;
  constructor(code: number, message = "refused") {
    super(message);
    this.code = code;
  }
}
type Answer = (args: any) => unknown;

async function start(opts: { answers?: Record<string, Answer>; expiresIn?: number; scopes?: string[]; places?: unknown } = {}) {
  const dir = path.join(root, String(++seq));
  fs.mkdirSync(dir);
  const file = (name: string) => path.join(dir, name);
  fs.writeFileSync(file("discord.json"), JSON.stringify({ clientId: id(9), clientSecret: "fake" }));
  const tokens = { clientId: id(9), accessToken: "a", refreshToken: "r", expiresAt: Date.now() + (opts.expiresIn ?? 6 * 864e5), scopes: opts.scopes ?? SCOPES };
  fs.writeFileSync(file("tokens.json"), JSON.stringify(tokens));
  if (opts.places !== undefined) fs.writeFileSync(file("channels.json"), typeof opts.places === "string" ? opts.places : JSON.stringify(opts.places));

  address = process.platform === "win32" ? `\\\\?\\pipe\\edgecord-test-${process.pid}-${seq}` : file("s");
  const subs = new Set<string>();
  const casts: { event: string; data: any }[] = [];
  let socket: net.Socket | undefined;
  let connections = 0;
  const server = net.createServer((s) => {
    socket = s;
    connections++;
    subs.clear();
    const decoder = new FrameDecoder();
    const send = (data: unknown) => void (s.writable && s.write(encodeFrame(OP.FRAME, data)));
    s.on("error", () => {});
    s.on("data", (chunk) => {
      for (const f of decoder.push(chunk)) {
        if (f.op === OP.HANDSHAKE) send({ cmd: "DISPATCH", evt: "READY", data: {} });
        if (f.op !== OP.FRAME) continue;
        const { cmd, args, evt, nonce } = f.data as { cmd: string; args: any; evt?: string; nonce: string };
        const reply = (data: unknown, error?: string) => send({ cmd, nonce, evt: error ?? null, data });
        const key = `${evt}:${args.channel_id ?? ""}`;
        if (cmd === "SUBSCRIBE") subs.add(key);
        if (cmd === "UNSUBSCRIBE") subs.delete(key);
        if (cmd === "SUBSCRIBE" || cmd === "UNSUBSCRIBE") {
          setTimeout(() => reply({}), 8); // slower than a click
          continue;
        }
        const answer = opts.answers?.[cmd] ?? (() => (cmd === "AUTHENTICATE" ? { user: SELF } : cmd === "GET_SELECTED_VOICE_CHANNEL" ? null : {}));
        Promise.resolve()
          .then(() => answer(args))
          .then(
            (data) => reply(data),
            (e: Refused) => reply({ code: e.code ?? 1000, message: e.message }, "ERROR"),
          );
      }
    });
  });
  await new Promise<void>((r) => server.listen(address, r));
  const mod = createDiscordModule();
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  await mod.start!({ dir, log: log as never, clientCount: () => 1, broadcast: (event, data) => void casts.push({ event, data: structuredClone(data) }) });
  const state = () => mod.handle("state", undefined) as Promise<DiscordState>;
  return {
    mod,
    file,
    subs,
    casts,
    state,
    messages: () => mod.handle("messages", undefined) as Promise<DiscordMessage[]>,
    connections: () => connections,
    status: (s: string, ms?: number) => until(`status ${s}`, async () => (await state()).status === s, ms),
    push: (evt: string, data: unknown) => socket!.write(encodeFrame(OP.FRAME, { cmd: "DISPATCH", evt, data })),
    quit: () => socket!.destroy(),
    async end() {
      await mod.stop!();
      socket?.destroy();
      await new Promise((r) => server.close(r));
    },
  };
}
const oauth = (status: number, body: unknown) => {
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
};
const noNetwork = () => {
  globalThis.fetch = (async () => {
    throw new Error("fetch failed");
  }) as typeof fetch;
};

test("no network when the PC starts: the authorization is kept, and used while it is still valid", async () => {
  noNetwork();
  const d = await start({ expiresIn: 3600e3 });
  await d.status("ready");
  assert.ok(fs.existsSync(d.file("tokens.json")));
  await d.end();
});

test("no network and an expired token: tries again by itself, keeps the authorization", async () => {
  noNetwork();
  const d = await start({ expiresIn: -1000 });
  await d.status("error");
  assert.ok(fs.existsSync(d.file("tokens.json")));
  oauth(200, { access_token: "b", refresh_token: "r2", expires_in: 604800, scope: SCOPES.join(" ") });
  await d.status("ready", 7000);
  assert.equal(JSON.parse(fs.readFileSync(d.file("tokens.json"), "utf8")).accessToken, "b");
  await d.end();
});

test("a revoked authorization asks for a new one", async () => {
  oauth(400, { error: "invalid_grant" });
  const d = await start({ expiresIn: 3600e3 });
  await d.status("unauthorized");
  assert.ok(!fs.existsSync(d.file("tokens.json")));
  await d.end();

  const e = await start({ answers: { AUTHENTICATE: () => Promise.reject(new Refused(4009)) } });
  await e.status("unauthorized");
  assert.ok(!fs.existsSync(e.file("tokens.json")));
  await e.end();
});

test("a setup that fails once starts over by itself", async () => {
  let n = 0;
  const d = await start({ answers: { GET_VOICE_SETTINGS: () => (n++ ? {} : Promise.reject(new Refused(1000))) } });
  await d.status("error");
  await d.status("ready", 7000);
  assert.equal(d.connections(), 2);
  await d.end();
});

test("refusing the newer permissions keeps EdgeCord working", async () => {
  const d = await start({ scopes: CORE_SCOPES, answers: { AUTHORIZE: () => Promise.reject(new Refused(5000)) } });
  await d.status("ready");
  await d.mod.handle("authorize", undefined);
  await until("back to ready", async () => d.casts.some((c) => c.event === "state" && c.data.status === "authorizing") || (await d.state()).status === "ready");
  await d.status("ready");
  await d.mod.handle("mute", undefined);
  await d.end();
});

test("accepting them signs in again with the new token", async () => {
  oauth(200, { access_token: "new", refresh_token: "r2", scope: SCOPES.join(" ") });
  const seen: string[] = [];
  const d = await start({
    scopes: CORE_SCOPES,
    answers: {
      AUTHORIZE: () => ({ code: "c" }),
      // Signing in twice on one connection is refused.
      AUTHENTICATE: ({ access_token }) => (seen.push(access_token), seen.length === 2 ? Promise.reject(new Refused(1000, "already")) : { user: SELF }),
    },
  });
  await d.status("ready");
  await sleep(150); // the first sign-in is over
  await d.mod.handle("authorize", undefined);
  await until("all permissions", async () => { const s = await d.state(); return s.status === "ready" && !s.missingScopes; });
  assert.deepEqual(seen, ["a", "new", "new"]);
  await d.end();
});

const text = (mid: string, content: string, at: number, author = user(2, "Bob")) => ({ id: mid, content, author, timestamp: new Date(at).toISOString() });

test("chat: an edit of a message older than the list is not a new message", async () => {
  const d = await start({ answers: { GET_CHANNEL: () => ({ id: id(50), type: 0, guild_id: id(70), name: "a", messages: [text("200", "recent", 2e12)] }) } });
  await d.status("ready");
  await d.mod.handle("chat", { channelId: id(50) });
  d.push("MESSAGE_UPDATE", { channel_id: id(50), message: text("100", "old, edited", 1e12) });
  d.push("MESSAGE_UPDATE", { channel_id: id(50), message: text("200", "recent, edited", 2e12) });
  await until("the edit", async () => (await d.messages())[0]?.content === "recent, edited");
  assert.equal((await d.messages()).length, 1);
  await d.end();
});

test("chat: switching empties the old messages at once, says it loads, then shows the new ones", async () => {
  const d = await start({
    answers: {
      GET_CHANNEL: async ({ channel_id }) => {
        if (channel_id === id(51)) await sleep(100);
        return { id: channel_id, type: 0, guild_id: id(70), name: channel_id === id(51) ? "b" : "a", messages: [text(channel_id, `in ${channel_id}`, 2e12)] };
      },
    },
  });
  await d.status("ready");
  await d.mod.handle("chat", { channelId: id(50) });
  d.casts.length = 0;
  await d.mod.handle("chat", { channelId: id(51) });
  const lists = d.casts.filter((c) => c.event === "messages").map((c) => c.data.map((m: DiscordMessage) => m.content));
  assert.deepEqual(lists, [[], [`in ${id(51)}`]]);
  const named = d.casts.find((c) => c.event === "state" && c.data.chat?.id === id(51));
  assert.equal(named?.data.chat.loading, true);
  assert.equal((await d.state()).chat?.loading, undefined);
  await d.end();
});

for (const hop of [0, 5, 12, 25])
  test(`voice: changing channel ${hop} ms after joining leaves nothing of the first one behind`, async () => {
    const d = await start({
      answers: { GET_CHANNEL: ({ channel_id }) => ({ id: channel_id, type: 2, name: channel_id === id(60) ? "A" : "B", voice_states: [{ user: channel_id === id(60) ? user(2, "Ann") : user(3, "Bob") }], messages: [] }) },
    });
    await d.status("ready");
    await sleep(150); // signed in, nothing else on its way
    d.push("VOICE_CHANNEL_SELECT", { channel_id: id(60) });
    await sleep(hop);
    d.push("VOICE_CHANNEL_SELECT", { channel_id: id(61) });
    await until("events of B", () => [...d.subs].filter((s) => s.endsWith(id(61))).length >= 5);
    await sleep(40);
    assert.deepEqual([...d.subs].filter((s) => s.endsWith(id(60))), []);
    assert.deepEqual((await d.state()).channel?.users.map((u) => u.name), ["Bob"]);
    await d.end();
  });

test("voice: a channel joined while EdgeCord signs in is not forgotten", async () => {
  let asked = false;
  const d = await start({
    answers: {
      GET_SELECTED_VOICE_CHANNEL: async () => ((asked = true), await sleep(60), null),
      GET_CHANNEL: ({ channel_id }) => ({ id: channel_id, type: 2, name: "A", voice_states: [{ user: user(2, "Ann") }], messages: [] }),
    },
  });
  await until("the question", () => asked);
  d.push("VOICE_CHANNEL_SELECT", { channel_id: id(60) });
  await sleep(200);
  assert.equal((await d.state()).channel?.name, "A");
  await d.end();
});

test("Discord closing ends the ringing and the camera", async () => {
  const d = await start();
  await d.status("ready");
  d.push("VIDEO_STATE_UPDATE", { active: true });
  d.push("NOTIFICATION_CREATE", { channel_id: id(80), title: "Bob", body: "", message: { id: "9", type: 3, author: user(2, "Bob") } });
  await until("ringing", async () => !!(await d.state()).ringing);
  d.quit();
  await d.status("offline");
  const s = await d.state();
  assert.deepEqual([s.ringing, s.video], [null, false]);
  await d.end();
});

test("a DM left as the chat still counts its unread messages, until seen or answered", async () => {
  const d = await start({ answers: { GET_CHANNEL: () => ({ id: id(80), type: 1, messages: [] }) } });
  const unread = async () => ((await d.mod.handle("dms", undefined)) as DiscordDm[])[0]?.unread;
  await d.status("ready");
  await d.mod.handle("chat", { channelId: id(80), name: "Bob" });
  const receive = async (mid: string) => {
    d.push("NOTIFICATION_CREATE", { channel_id: id(80), title: "Bob", body: "hey", message: { id: mid, type: 0, author: user(2, "Bob") } });
    d.push("MESSAGE_CREATE", { channel_id: id(80), message: text(mid, "hey", 2e12) });
    await until("the message", async () => (await d.messages()).some((m) => m.id === mid));
    assert.equal(await unread(), 1);
  };
  await receive("10");
  await d.mod.handle("seen", { channelId: id(80) });
  assert.equal(await unread(), 0);
  await receive("11");
  d.push("MESSAGE_CREATE", { channel_id: id(80), message: text("12", "yes", 2e12, SELF) });
  await until("our answer", async () => (await unread()) === 0);
  await d.end();
});

test("channels.json: many saves at once leave one whole file with the last state", async () => {
  const file = path.join(root, "saver.json");
  let value = "";
  const save = createSaver(file, () => JSON.stringify({ value }), (e) => assert.fail(e));
  for (let round = 0; round < 40; round++) {
    const all = Array.from({ length: 12 }, (_, i) => {
      value = "x".repeat(((i * 37 + round * 11) % 90) * 100);
      return save();
    });
    await Promise.all(all);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).value, value);
  }
  assert.deepEqual(fs.readdirSync(root).filter((f) => f.endsWith(".tmp")), []);
});

test("channels.json: one that cannot be read is kept aside", async () => {
  const d = await start({ places: '{"favorites":[' });
  assert.equal(fs.readFileSync(d.file("channels.json.broken"), "utf8"), '{"favorites":[');
  await d.end();
});

test("the keyboard helper that could not start is started again next time", { skip: process.platform !== "win32" }, async () => {
  const k = new DiscordKeyboard();
  const PATH = process.env.PATH;
  process.env.PATH = "";
  try {
    await assert.rejects(k.remember(), /ENOENT/);
    await assert.rejects(k.remember(), /ENOENT/, "a new try, not a dead helper that never answers");
  } finally {
    process.env.PATH = PATH;
    k.close();
  }
});
