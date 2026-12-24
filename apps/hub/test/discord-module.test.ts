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
import { parseProfiles } from "../src/modules/discord/profiles.ts";
import { CORE_SCOPES, SCOPES, configProblem } from "../src/modules/discord/state.ts";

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

/** A made-up voice channel; `set` keeps what EdgeCord asked for each person. */
const room = (people: { n: number; name: string; volume?: number; mute?: boolean }[], set: any[]) => ({
  GET_CHANNEL: ({ channel_id }: any) => ({
    id: channel_id,
    type: 2,
    name: "A",
    messages: [],
    voice_states: [{ user: SELF }, ...people.map((p) => ({ user: user(p.n, p.name), volume: p.volume ?? 100, mute: !!p.mute }))],
  }),
  SET_USER_VOICE_SETTINGS: (args: any) => (set.push(args), { volume: args.volume, mute: args.mute }),
});

test("volume profiles: saved from the call, put back in one go, also for who joins later, once each", async () => {
  const set: any[] = [];
  const d = await start({ answers: room([{ n: 2, name: "Ann", volume: 100 }, { n: 3, name: "Bob", mute: true }], set) });
  await d.status("ready");
  await assert.rejects(async () => d.mod.handle("save-volume-profile", { name: "Game" }), /call|appel/i, "nobody to save");
  await sleep(100);
  d.push("VOICE_CHANNEL_SELECT", { channel_id: id(60) });
  await until("the call", async () => (await d.state()).channel?.users.length === 3);

  await d.mod.handle("user", { userId: id(2), volume: 50 });
  const p = (await d.mod.handle("save-volume-profile", { name: "  Game " })) as any;
  assert.deepEqual([p.name, p.people.map((x: any) => [x.name, x.volume, x.localMute])], ["Game", [["Ann", 50, false], ["Bob", 100, true]]]);
  assert.equal((await d.state()).volumeProfile, p.id);
  assert.equal(JSON.parse(fs.readFileSync(d.file("volume-profiles.json"), "utf8"))[0].name, "Game");

  await d.mod.handle("user", { userId: id(2), volume: 150, localMute: true });
  set.length = 0;
  await d.mod.handle("apply-volume-profile", { id: p.id });
  assert.deepEqual(set.map((s) => [s.user_id, s.volume, s.mute]), [[id(2), 12.5, false], [id(3), 100, true]]);

  // Bob leaves, comes back: already set in this call. Someone unknown: left alone.
  set.length = 0;
  d.push("VOICE_STATE_DELETE", { user: user(3, "Bob") });
  d.push("VOICE_STATE_CREATE", { user: user(3, "Bob"), volume: 100 });
  d.push("VOICE_STATE_CREATE", { user: user(4, "Cid"), volume: 100 });
  await sleep(60);
  assert.deepEqual(set, []);

  // Another call: the profile is off until asked again, then waits for those not there yet.
  d.push("VOICE_CHANNEL_SELECT", { channel_id: null });
  await until("left", async () => !(await d.state()).channel);
  assert.equal((await d.state()).volumeProfile, undefined);
  await d.end();
});

test("volume profiles: someone who joins after it was put on gets their volume", async () => {
  const set: any[] = [];
  const people = [{ n: 2, name: "Ann" }, { n: 3, name: "Bob", volume: 12.5 }];
  const d = await start({ answers: room(people, set) });
  await d.status("ready");
  await sleep(100);
  d.push("VOICE_CHANNEL_SELECT", { channel_id: id(60) });
  await until("the call", async () => (await d.state()).channel?.users.length === 3);
  const p = (await d.mod.handle("save-volume-profile", { name: "Evening" })) as any;
  people.pop();
  d.push("VOICE_CHANNEL_SELECT", { channel_id: id(61) });
  await until("the other call", async () => (await d.state()).channel?.id === id(61));
  await d.mod.handle("apply-volume-profile", { id: p.id });
  set.length = 0;
  d.push("VOICE_STATE_CREATE", { user: user(3, "Bob"), volume: 100 });
  await until("Bob's volume", () => set.length > 0);
  assert.deepEqual([set[0].user_id, set[0].volume], [id(3), 12.5]);
  // Renamed without a call, then deleted.
  await d.mod.handle("save-volume-profile", { id: p.id, name: "Night" });
  assert.deepEqual(((await d.mod.handle("volume-profiles", undefined)) as any[]).map((x) => [x.name, x.people.length]), [["Night", 2]]);
  await d.mod.handle("delete-volume-profile", { id: p.id });
  assert.deepEqual(await d.mod.handle("volume-profiles", undefined), []);
  await d.end();
});

test("volume profiles: a file with anything in it", () => {
  assert.deepEqual(parseProfiles("x"), []);
  const [p, ...rest] = parseProfiles([{ id: "a", name: " G ", people: [{ id: id(2), volume: 999, avatar: "https://evil" }, { id: "../x", volume: 5 }, { id: id(2), volume: 5 }] }, { id: "a", name: "twice" }, { id: "b" }]);
  assert.equal(rest.length, 0);
  assert.equal(p!.name, "G");
  assert.deepEqual(p!.people[0], { id: id(2), name: "?", avatar: undefined, volume: 200, localMute: false });
});

for (const known of [true, false])
  test(`a caller who gives up ${known ? "stops the ringing at once" : "that Discord tells nothing about: it goes on ringing"}`, async () => {
    let there = known;
    const d = await start({ answers: { GET_CHANNEL: () => ({ id: id(80), type: 1, messages: [], voice_states: there ? [{ user: user(2, "Bob") }] : [] }) } });
    await d.status("ready");
    d.push("NOTIFICATION_CREATE", { channel_id: id(80), title: "Bob", body: "", message: { id: "9", type: 3, author: user(2, "Bob") } });
    await until("ringing", async () => !!(await d.state()).ringing);
    await sleep(1800);
    assert.ok((await d.state()).ringing, "still calling");
    there = false;
    await sleep(1800);
    assert.equal(!!(await d.state()).ringing, !known);
    await d.end();
  });

test("chat: #channel mentions get their real name, even when it comes after the messages", async () => {
  const d = await start({
    answers: {
      GET_CHANNEL: () => ({ id: id(50), type: 0, guild_id: id(70), name: "a", messages: [text("1", `see <#${id(52)}> and <#${id(99)}>`, 2e12)] }),
      GET_CHANNELS: async () => (await sleep(80), { channels: [{ id: id(52), name: "clips", type: 0 }] }),
    },
  });
  await d.status("ready");
  await d.mod.handle("chat", { channelId: id(50) });
  await until("the name", async () => !!(await d.messages())[0]?.content.startsWith("see #clips and #"));
  assert.doesNotMatch((await d.messages())[0]!.content, /99/);
  await d.end();
});

test("a wrong Client Secret says so", async () => {
  oauth(401, { error: "invalid_client" });
  const d = await start({ expiresIn: -1000 });
  await d.status("error");
  assert.match((await d.state()).message!, /Client Secret/);
  assert.ok(fs.existsSync(d.file("tokens.json")));
  await d.end();
  assert.match(configProblem("", "Invalid Client ID")!, /Client ID/);
  assert.match(configProblem("", "OAuth2 Error: invalid_request: Missing \"redirect_uri\" in request.")!, /Redirects/);
  assert.equal(configProblem("access_denied", "User denied"), undefined);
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

// --- favorite friends, voice alerts, clearing notifications -------------------------------------------------------

test("friends: found by a search over every server, and saved", async () => {
  const inside = new Map<string, { user: object; nick?: string }[]>([[id(201), []], [id(202), [{ user: user(31, "milo"), nick: "Captain" }]]]);
  const d = await start({
    answers: {
      GET_GUILDS: () => ({ guilds: [{ id: id(100), name: "Owls" }, { id: id(101), name: "Pixels" }] }),
      GET_CHANNELS: ({ guild_id }) => ({ channels: [{ id: guild_id === id(100) ? id(201) : id(202), name: "voice", type: 2 }, { id: id(300), name: "text", type: 0 }] }),
      GET_CHANNEL: ({ channel_id }) => ({ id: channel_id, type: 2, voice_states: inside.get(channel_id) ?? [] }),
    },
  });
  await d.status("ready");
  const ask = (action: string, payload?: unknown) => d.mod.handle(action, payload) as Promise<any>;
  assert.deepEqual((await ask("people", { query: "capt" })).map((p: any) => [p.id, p.name, p.voice.guild]), [[id(31), "milo", "Pixels"]]);
  await assert.rejects(ask("friend", { userId: id(99) }), /not found/);
  await ask("friend", { userId: id(31), value: true });
  assert.equal((await ask("friends"))[0].voice.channelId, id(202));
  await until("saved", () => fs.existsSync(d.file("channels.json")) && JSON.parse(fs.readFileSync(d.file("channels.json"), "utf8")).friends[0]?.id === id(31));

  await d.end();
});

test("a friend coming to voice is told, with the channel to join", async () => {
  let people: object[] = [];
  const d = await start({
    places: { friends: [{ id: id(31), name: "old name" }, { id: "nope", name: "x" }] },
    answers: {
      GET_GUILDS: () => ({ guilds: Array.from({ length: 3 }, (_, i) => ({ id: id(100 + i), name: "Owls" })) }),
      GET_CHANNELS: ({ guild_id }) => ({ channels: guild_id === id(100) ? [{ id: id(201), name: "stage", type: 13 }] : [] }),
      GET_CHANNEL: ({ channel_id }) => ({ id: channel_id, type: 13, voice_states: people }),
    },
  });
  await d.status("ready");
  await sleep(200); // the first look is done
  people = [{ user: user(31, "milo") }];
  await d.mod.handle("people", undefined); // reads every server now
  const told = d.casts.filter((c) => c.event === "voice-alert").map((c) => c.data);
  assert.deepEqual(told.map((n) => [n.kind, n.title, n.voice.channel, n.voice.guild, n.voice.friend]), [["voice", "milo", "stage", "Owls", true]]);
  assert.deepEqual(d.casts.filter((c) => c.event === "friends").at(-1)!.data.map((f: any) => [f.name, f.voice.channelId]), [["milo", id(201)]]);
  await d.end();
});

test("a favorite channel tells when someone opens it, unless its alert is off", async () => {
  let people: object[] = [];
  const d = await start({
    places: { favorites: [{ id: id(201), name: "squad", guildId: id(100) }] },
    answers: {
      GET_GUILDS: () => ({ guilds: Array.from({ length: 3 }, (_, i) => ({ id: id(100 + i), name: "g" })) }),
      GET_CHANNELS: ({ guild_id }) => ({ channels: guild_id === id(100) ? [{ id: id(201), name: "squad", type: 2 }] : [] }),
      GET_CHANNEL: ({ channel_id }) => ({ id: channel_id, type: 2, voice_states: people }),
    },
  });
  await d.status("ready");
  await sleep(200); // the first look is done
  people = [{ user: user(31, "milo") }];
  await d.mod.handle("people", undefined); // reads every server now
  const told = d.casts.filter((c) => c.event === "voice-alert");
  assert.equal(told.length, 1);
  assert.deepEqual([told[0]!.data.title, told[0]!.data.voice.channel, told[0]!.data.voice.friend], ["milo", "squad", false]);
  await d.mod.handle("channel-alert", { channelId: id(201), value: false });
  assert.deepEqual((await d.state()).quietChannels, [id(201)]);
  await d.end();
});

test("clearing notifications: one conversation, then everything, but not a call that rings", async () => {
  const d = await start({ answers: { GET_CHANNEL: ({ channel_id }) => ({ id: channel_id, type: 1, voice_states: [] }) } });
  await d.status("ready");
  const notify = (n: number, channel: number, type = 0) =>
    d.push("NOTIFICATION_CREATE", { channel_id: id(channel), title: "Lina", body: "hey", message: { id: id(n), type, author: user(40, "lina") } });
  notify(501, 60); notify(502, 60); notify(503, 61); notify(504, 62, 3);
  d.push("NOTIFICATION_CREATE", { channel_id: id(70), title: "Milo (#lfg, Owls)", body: "hey", message: { id: id(505), type: 0, guild_id: id(100), author: user(31, "milo") } });
  const list = () => d.mod.handle("notifications", undefined) as Promise<any[]>;
  const unread = async () => ((await d.mod.handle("dms", undefined)) as DiscordDm[]).reduce((n, x) => n + x.unread, 0);
  await until("all five", async () => (await list()).length === 5);
  await d.mod.handle("clear-notifications", { channelId: id(60) });
  assert.deepEqual([(await list()).length, await unread(), (await d.state()).unread], [3, 2, 3]);
  await d.mod.handle("clear-notifications", { direct: true });
  assert.deepEqual([(await list()).map((n) => n.kind), await unread()], [["mention", "call"], 0]);
  await d.mod.handle("clear-notifications", undefined);
  assert.deepEqual([(await list()).map((n) => n.kind), await unread()], [["call"], 0]);
  // Never the real helper: it would press Esc in the Discord of this PC.
  const decline = DiscordKeyboard.prototype.decline;
  DiscordKeyboard.prototype.decline = async () => {};
  try {
    await d.mod.handle("ignore-call", undefined);
  } finally {
    DiscordKeyboard.prototype.decline = decline;
  }
  await d.mod.handle("clear-notifications", undefined);
  assert.deepEqual([(await list()).length, (await d.state()).unread], [0, 0]);
  await d.end();
});
