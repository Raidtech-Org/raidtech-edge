import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { candidates, readDiscovery } from "../../../modules/jellyfin/api.ts";
import { createJellyfin } from "../../../modules/jellyfin/hub.ts";
import { withoutToken } from "../../../modules/jellyfin/here.ts";
import { episodeCode, positionAt, readImg, runtime, segmentAt, steady, toSegments } from "../../../modules/jellyfin/map.ts";
import type { JfDetail, JfHome, JfNow, JfPage, JfState } from "../../../modules/jellyfin/types.ts";
// @ts-expect-error a plain script, shared with the demos
import { startFakeJellyfin, uid } from "../../../tools/demos/fakes/jellyfin-server.mjs";
import { silentLogger } from "../src/log.ts";

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups) await c();
});
const wait = async (what: string, ok: () => boolean, ms = 6000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`never: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

async function setup(opts: { signedIn?: boolean; version?: string } = {}) {
  const jf = await startFakeJellyfin({ version: opts.version });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edgefin-"));
  if (opts.signedIn !== false)
    fs.writeFileSync(path.join(dir, "account.json"), JSON.stringify({ deviceId: "test-pc", server: { name: "Attic", url: jf.url, version: "10.11.4" }, token: "fake-token", userId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1", user: "Voyager" }));
  const states: JfState[] = [];
  const m = createJellyfin({ discover: async () => [{ name: "Attic", url: jf.url }] });
  await m.start!({ dir, log: silentLogger, clientCount: () => 1, broadcast: (_e: string, s: unknown) => void states.push(s as JfState) } as never);
  cleanups.push(() => m.stop?.(), () => jf.close(), () => fs.rmSync(dir, { recursive: true, force: true }));
  const ask = <T = JfState>(action: string, payload?: unknown) => m.handle!(action, payload) as Promise<T>;
  const sent = (route: RegExp) => jf.log.filter((l: { route: string }) => route.test(l.route));
  return { jf, m, dir, states, ask, sent };
}

test("addresses: Jellyfin's port first, what was typed otherwise, never a login nor another scheme", () => {
  assert.deepEqual(candidates("192.168.1.20"), ["http://192.168.1.20:8096", "https://192.168.1.20", "http://192.168.1.20"]);
  assert.deepEqual(candidates("https://tv.example.com/jellyfin/"), ["https://tv.example.com/jellyfin"]);
  assert.deepEqual(candidates("http://nas"), ["http://nas", "http://nas:8096"]);
  assert.deepEqual(candidates("file:///c:/x"), []);
  assert.deepEqual(candidates("http://me:secret@nas"), []);
  assert.equal(readDiscovery('{"Address":"http://10.0.0.4:8096","Id":"x","Name":"Attic"}')?.url, "http://10.0.0.4:8096");
  assert.equal(readDiscovery("hello"), undefined);
});

test("words and pictures", () => {
  assert.equal(episodeCode({ IndexNumber: 4, ParentIndexNumber: 2 }, "en"), "S2 E4");
  assert.equal(episodeCode({ IndexNumber: 3, ParentIndexNumber: 0 }, "fr"), "Spécial 3");
  assert.equal(runtime(8_040_000), "2 h 14");
  assert.ok(readImg(`/img/${uid("film1")}/Primary/320`));
  assert.equal(readImg(`/img/${uid("film1")}/Primary/333`), undefined);
  assert.equal(readImg("/img/../../System/Primary/320"), undefined);
});

test("the clock on screen neither jumps back nor hides a seek", () => {
  const n = (position: number, at: number, over: Partial<JfNow> = {}) => ({ id: "a", position, at, paused: false, duration: 100_000, segments: [], ...over }) as unknown as JfNow;
  const first = n(10_000, 0);
  // No new report from the player: our clock goes on.
  const second = steady(first, n(10_000, 1500), 10_000, 3500);
  assert.equal(positionAt(second, 1500), 11_500);
  // A report a little late: the same clock.
  assert.equal(positionAt(steady(second, n(12_000, 3000), 10_000, 3500), 3000), 13_000);
  // Someone moved in the film with another remote.
  assert.equal(positionAt(steady(second, n(60_000, 3000), 10_000, 3500), 3000), 60_000);
  assert.equal(positionAt(steady(second, n(2_000, 3000), 10_000, 3500), 3000), 2_000);
  // Paused: the state stays the same from one round to the next.
  const paused = n(20_000, 5000, { paused: true });
  assert.deepEqual(steady(paused, n(20_000, 8000, { paused: true }), 20_000, 3500), paused);
  const s = toSegments([{ Type: "Intro", StartTicks: 10_000_000, EndTicks: 50_000_000 }, { Type: "Unknown", StartTicks: 0, EndTicks: 9 }]);
  assert.equal(s.length, 1);
  assert.equal(segmentAt(n(0, 0, { segments: s }), 2000)?.kind, "intro");
  assert.equal(segmentAt(n(0, 0, { segments: s }), 4500), undefined);
});

test("Quick Connect: address, code, sign-in; the token stays on the PC", async () => {
  const { jf, ask, states, dir } = await setup({ signedIn: false });
  assert.equal((await ask("state")).setup, "server");
  assert.equal((await ask("discover")).found.length, 1);
  await assert.rejects(ask("server", { address: "not an address" }), /address/);
  const s = await ask("server", { address: jf.url });
  assert.equal(s.setup, "link");
  assert.equal(s.quick?.code, "428913");
  jf.approve();
  await wait("signed in", () => states.at(-1)?.setup === "ok" && states.at(-1)!.players.length === 2, 9000);
  assert.equal(states.at(-1)!.user, "Voyager");
  assert.equal(states.at(-1)!.quick, undefined);
  assert.ok(!JSON.stringify(states).includes("fake-token") && !JSON.stringify(states).includes("quick-secret"));
  assert.match(fs.readFileSync(path.join(dir, "account.json"), "utf8"), /fake-token/);
  const out = await ask("sign-out");
  assert.equal(out.setup, "link");
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "account.json"), "utf8"), /fake-token/);
});

test("a server too old is refused, in words", async () => {
  const { jf, ask } = await setup({ signedIn: false, version: "10.8.13" });
  await assert.rejects(ask("server", { address: jf.url }), /10\.9/);
});

test("what plays: tracks, chapters, parts to skip; the commands reach the player", async () => {
  const { jf, ask, sent, states } = await setup();
  jf.start(0, uid("ep0-2-3"), 70);
  await ask("refresh");
  await wait("chapters and segments", () => (states.at(-1)?.players[0]?.now?.segments.length ?? 0) === 2);
  const n = (await ask("state")).players[0]!.now!;
  assert.equal(n.subtitle, "Harbor Nine · S2 E3");
  assert.equal(n.audio.length, 3);
  assert.equal(n.subs.length, 3);
  assert.equal(n.chapters.length, 4);
  assert.ok(n.position >= 70_000);

  await ask("command", { name: "playpause", value: false });
  await ask("command", { name: "playpause" });
  assert.deepEqual(sent(/Playing\/(Pause|Unpause)/).map((l: { route: string }) => l.route.split("/").at(-1)), ["Unpause", "Pause"]);
  assert.equal((await ask("state")).players[0]!.now!.paused, true);
  await ask("command", { name: "seek", value: 150_000 });
  assert.equal(sent(/Playing\/Seek/).at(-1).query.seekPositionTicks, "1500000000");
  assert.equal((await ask("state")).players[0]!.now!.position, 150_000);
  await ask("command", { name: "volume", value: 140 });
  assert.deepEqual(sent(/Command$/).at(-1).body, { Name: "SetVolume", Arguments: { Volume: "100" } });
  await ask("command", { name: "subtitles", value: -1 });
  assert.deepEqual(sent(/Command$/).at(-1).body, { Name: "SetSubtitleStreamIndex", Arguments: { Index: "-1" } });
  await assert.rejects(ask("command", { name: "audio", value: 99 }));
  await assert.rejects(ask("command", { name: "DisplayMessage" }), /unknown/);
  // The remote pad of a player where nothing plays.
  await ask("command", { name: "MoveUp", player: "fake-shim-device" });
  assert.equal(sent(/Command$/).at(-1).body.Name, "MoveUp");
  await assert.rejects(ask("command", { name: "stop", player: "fake-shim-device" }), /Nothing/);
});

test("the library: home, pages, a series, play and marks", async () => {
  const { ask, sent } = await setup();
  await ask("refresh");
  const home = await ask<JfHome>("home");
  assert.deepEqual(home.libraries.map((l) => l.type), ["movies", "tvshows", "music"]);
  assert.equal(home.latest.length, 3);
  assert.ok(home.resume.every((i) => i.progress > 0));
  const films = await ask<JfPage>("browse", { library: home.libraries[0]!.id, type: "movies", sort: "name", unplayed: true });
  assert.equal(films.total, 11);
  assert.equal((await ask<JfPage>("browse", { search: "harbor" })).items[0]?.title, "The Harbormaster");
  await assert.rejects(ask("browse", { library: "../System", type: "movies" }));

  const d = await ask<JfDetail>("detail", { id: uid("series0") });
  assert.equal(d.seasons?.length, 2);
  assert.equal(d.next?.id, uid("ep0-2-3"));
  assert.equal(d.season, uid("season0-2"));
  assert.equal(d.children?.length, 8);
  assert.equal((await ask<JfDetail>("detail", { id: uid("season0-1") })).season, uid("season0-1"));
  assert.equal((await ask<JfDetail>("detail", { id: uid("album0") })).children?.length, 6);

  // A series plays its next episode; a film goes on where it was left.
  await ask("play", { id: uid("series0"), mode: "resume" });
  assert.equal(sent(/\/Playing$/).at(-1).query.itemIds, uid("ep0-2-3"));
  assert.deepEqual(await ask("play", { id: uid("film1"), mode: "resume", player: "fake-shim-device" }), { player: "XENEON-RIG" });
  assert.equal(sent(/\/Playing$/).at(-1).query.startPositionTicks, String(41 * 60_000 * 10_000));
  assert.equal((await ask("state")).target, "fake-shim-device");
  await ask("mark", { id: uid("film0"), what: "favorite", value: true });
  await ask("mark", { id: uid("film0"), what: "favorite", value: false });
  assert.deepEqual(sent(/UserFavoriteItems/).map((l: { method: string }) => l.method), ["POST", "DELETE"]);
});

test("the server goes away and comes back; a refused token asks to sign in again", async () => {
  const { jf, ask } = await setup();
  await ask("refresh");
  jf.down(true);
  let s = await ask("refresh");
  assert.match(s.error ?? "", /does not answer/);
  assert.equal(s.setup, "ok");
  jf.down(false);
  s = await ask("refresh");
  assert.equal(s.error, undefined);
  assert.equal(s.players.length, 2);
  jf.revoke();
  s = await ask("refresh");
  assert.equal(s.setup, "link");
  assert.match(s.error ?? "", /signed this PC out/);
});

test("on the Xeneon: the file with its parts, the queue, what the server is told; the token never gets out", async () => {
  const { m, ask, sent } = await setup();
  const web = http.createServer(async (req, res) => {
    if (!(await m.http!(new URL(req.url!, "http://x").pathname.replace("/m/jellyfin", ""), req, res))) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => web.listen(0, "127.0.0.1", ok));
  cleanups.push(() => web.close());
  const get = (p: string, headers?: Record<string, string>) => fetch(`http://127.0.0.1:${(web.address() as { port: number }).port}${p}`, { headers });
  const client = "page-one-1";
  await ask("refresh");
  await ask("target", { player: "here" });
  await assert.rejects(ask("play", { id: uid("film1"), mode: "resume" }), /Invalid/);
  await ask("play", { id: uid("film1"), mode: "resume", client });
  let h = (await ask("state")).here!;
  assert.equal(h.client, client);
  assert.equal(h.hls, false);
  assert.equal(h.now.position, 41 * 60_000);
  assert.equal(h.now.audioIndex, 1);
  const part = await get(h.url, { Range: "bytes=10-19" });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 10-19/1000");
  assert.equal(await part.text(), "0123456789");
  assert.match(await (await get(h.subs!)).text(), /^WEBVTT/);
  for (const bad of [h.url.replace(/[0-9a-f]{32}/, "0".repeat(32)), h.url.replace("file", "hls/master.m3u8"), h.subs!.replace("4.vtt", "5.vtt")]) assert.equal((await get(bad)).status, 404);

  await ask("here", { key: h.key, what: "progress", position: 60_000, paused: true, volume: 40 });
  await wait("progress told", () => sent(/Playing\/Progress$/).length === 1);
  assert.equal(sent(/Playing\/Progress$/).at(-1).body.PositionTicks, 60_000 * 10_000);
  // Text subtitles come and go over the same stream; another sound track takes the server.
  await ask("here", { key: h.key, what: "subtitles", value: -1 });
  assert.equal((await ask("state")).here!.key, h.key);
  assert.equal((await ask("state")).here!.subs, undefined);
  await assert.rejects(ask("here", { key: h.key, what: "audio", value: 4 }), /Invalid/);
  await ask("here", { key: h.key, what: "audio", value: 2 });
  assert.equal((await get(h.url)).status, 404);
  h = (await ask("state")).here!;
  assert.equal(h.hls, true);
  assert.equal(h.now.position, 60_000);
  const master = await (await get(h.url)).text();
  assert.match(master, /^main\.m3u8\?runtimeTicks=0$/m);
  const list = await (await get(h.url.replace("master.m3u8", "main.m3u8?runtimeTicks=0"))).text();
  assert.doesNotMatch(master + list + JSON.stringify(h), /fake-token|apikey/i);
  assert.equal((await get(h.url.replace("master.m3u8", "hls1/main/0.mp4?runtimeTicks=0"))).status, 200);
  assert.equal((await get(h.url.replace("master.m3u8", "hls1/..%2F..%2FSystem/0.mp4"))).status, 404);
  await ask("here", { key: h.key, what: "stop", position: 90_000 });
  assert.equal((await ask("state")).here, undefined);
  await wait("stop told", () => sent(/Playing\/Stopped$/).at(-1)?.body.PositionTicks === 90_000 * 10_000);
  await wait("the server stops converting", () => sent(/ActiveEncodings$/).length === 1);

  // A series goes on with its next episode by itself, and ends after its last.
  await ask("play", { id: uid("series1"), mode: "start", client });
  h = (await ask("state")).here!;
  assert.equal(h.first, true);
  await ask("here", { key: h.key, what: "ended" });
  const next = (await ask("state")).here!;
  assert.equal(next.now.id, uid("ep1-1-2"));
  // About the stream before: too late.
  await ask("here", { key: h.key, what: "stop" });
  assert.equal((await ask("state")).here!.key, next.key);
  await ask("play", { id: uid("ep1-1-6"), mode: "start", client });
  h = (await ask("state")).here!;
  assert.equal(h.last, true);
  await ask("here", { key: h.key, what: "ended" });
  assert.equal((await ask("state")).here, undefined);

  // A file this screen cannot read is asked for converted, once.
  await ask("play", { id: uid("song0-1"), mode: "start", client });
  h = (await ask("state")).here!;
  assert.equal(h.video, false);
  assert.equal(h.now.queue, 6);
  await ask("here", { key: h.key, what: "failed" });
  h = (await ask("state")).here!;
  assert.equal(h.hls, true);
  await assert.rejects(ask("here", { key: h.key, what: "failed" }), /could not play/);
  assert.equal((await ask("state")).here, undefined);

  // Picking another player stops what plays here.
  await ask("play", { id: uid("film0"), mode: "start", client });
  await ask("target", { player: "fake-tv-device" });
  assert.equal((await ask("state")).here, undefined);
  assert.equal(withoutToken("a?api_key=x&b=1 c?b=1&ApiKey=y d?ApiKey=z"), "a?b=1 c?b=1 d");
});
