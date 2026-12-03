import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { MediaAudioState, MediaLyrics, MediaState } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { ModuleContext } from "../src/module.ts";
import { audioKeyOf, parseLrc, pickCurrent, toAudio, toState, type RawAudio, type RawSession, type RawState } from "../src/modules/media/convert.ts";
import { createMediaModule } from "../src/modules/media/index.ts";
import { cleanTitle, fetchLyrics } from "../src/modules/media/lyrics.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-media-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ART = "4b6c6c5a9a1387bf778fa84d1e5b7e0a0909e4db.png";

const raw = (over: Partial<RawSession> = {}): RawSession => ({
  id: "Spotify.exe",
  app: "Spotify",
  iconSrc: "C:\\Spotify\\Spotify.exe",
  proc: "spotify",
  title: "Song",
  artist: "Artist",
  album: "Album",
  art: ART,
  color: "#5d747b",
  status: "playing",
  start: 0,
  end: 200_000,
  position: 60_000,
  updated: 1_000,
  shuffle: null,
  repeat: null,
  can: { toggle: true, next: true, previous: true, seek: true, shuffle: false, repeat: false },
  ...over,
});

const opts = { iconUrl: () => "/m/media/icons/x.png", artBase: "/m/media/art/", audioApps: [], now: 5_000 };

test("a raw session becomes a MediaSession", () => {
  const [s] = toState({ current: "Spotify.exe", sessions: [raw()] }, null, opts).sessions;
  assert.deepEqual(s, {
    id: "Spotify.exe",
    app: "Spotify",
    icon: "/m/media/icons/x.png",
    title: "Song",
    artist: "Artist",
    album: "Album",
    art: `/m/media/art/${ART}`,
    color: "#5d747b",
    status: "playing",
    duration: 200_000,
    position: 60_000,
    positionAt: 1_000,
    can: { play: true, pause: true, next: true, previous: true, seek: true, shuffle: false, repeat: false },
  });
});

test("unsafe or odd values from the helper are dropped", () => {
  const [s] = toState({ sessions: [raw({ art: "../../secret.png", color: "red;x", status: "weird", updated: 0, end: 0, repeat: "track", shuffle: true })] }, null, opts).sessions;
  assert.equal(s!.art, undefined);
  assert.equal(s!.color, undefined);
  assert.equal(s!.status, "stopped");
  assert.equal(s!.positionAt, 5_000);
  assert.equal(s!.duration, 0);
  assert.equal(s!.can.seek, false, "no seeking without a length");
  assert.equal(s!.repeat, "track");
  assert.equal(s!.shuffle, true);
});

test("closed players and empty sessions are hidden", () => {
  const state = toState({ sessions: [raw({ id: "a", status: "closed" }), raw({ id: "b", title: "", status: "paused" }), raw({ id: "c" })] }, null, opts);
  assert.deepEqual(state.sessions.map((s) => s.id), ["c"]);
});

test("current session: pinned, else Windows' one, else one that plays", () => {
  const s = toState({ sessions: [raw({ id: "a", status: "paused" }), raw({ id: "b" }), raw({ id: "c", status: "paused" })] }, null, opts).sessions;
  assert.equal(pickCurrent(s, "c", "a"), "c");
  assert.equal(pickCurrent(s, "gone", "b"), "b");
  assert.equal(pickCurrent(s, null, "a"), "b", "Windows' session is paused while another plays");
  assert.equal(pickCurrent(s, null, null), "b");
  assert.equal(pickCurrent([], null, "a"), null);
});

test("a media session finds its app in the volume mixer", () => {
  const apps = [{ key: "chrome" }, { key: "youtube music", name: "YouTube Music" }, { key: "spotify", name: "Spotify" }];
  assert.equal(audioKeyOf(raw(), apps), "spotify");
  assert.equal(audioKeyOf(raw({ id: "com.github.th-ch.youtube-music", app: "YouTube Music", proc: null }), apps), "youtube music");
  assert.equal(audioKeyOf(raw({ id: "Chrome", app: "Google Chrome", proc: null }), apps), "chrome");
  assert.equal(audioKeyOf(raw({ id: "vlc.exe", app: "VLC", proc: null }), apps), undefined);
});

test("audio state: percents, apps that play first, Windows' sounds last", () => {
  const a = toAudio(
    {
      device: "Speakers",
      volume: 0.456,
      mute: false,
      apps: [
        { key: "system", volume: 1 },
        { key: "steam", name: "Steam", volume: 1, active: false, path: "C:\\steam.exe" },
        { key: "spotify", name: "Spotify", volume: 0.5, mute: true, active: true },
      ],
    },
    "System sounds",
    (src) => (src.endsWith("steam.exe") ? "/m/media/icons/s.png" : undefined),
  );
  assert.equal(a.volume, 46);
  assert.equal(a.device, "Speakers");
  assert.deepEqual(a.apps.map((x) => x.key), ["spotify", "steam", "system"]);
  assert.deepEqual(a.apps[0], { key: "spotify", name: "Spotify", volume: 50, mute: true, active: true });
  assert.equal(a.apps[1]!.icon, "/m/media/icons/s.png");
  assert.equal(a.apps[2]!.name, "System sounds");
});

test("LRC lyrics are parsed and sorted", () => {
  const lines = parseLrc("[ar:Someone]\n[00:12.50] Hello\n[01:02.3][00:05.00]Chorus\nno time\n[00:20] Bye");
  assert.deepEqual(lines, [
    { time: 5_000, text: "Chorus" },
    { time: 12_500, text: "Hello" },
    { time: 20_000, text: "Bye" },
    { time: 62_300, text: "Chorus" },
  ]);
});

test("video extras are removed from titles before looking lyrics up", () => {
  assert.equal(cleanTitle("Song (Official Video)"), "Song");
  assert.equal(cleanTitle("Song [Lyrics]"), "Song");
  assert.equal(cleanTitle("Song - Remastered 2011"), "Song");
  assert.equal(cleanTitle("Song (feat. X)"), "Song (feat. X)");
});

test("lyrics: exact match, then search with the closest length", async () => {
  const urls: string[] = [];
  const fake = (async (input: string | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/api/get")) return new Response("{}", { status: 404 });
    return Response.json([
      { duration: 300, plainLyrics: "far" },
      { duration: 201, syncedLyrics: "[00:01.00] near", plainLyrics: "near" },
    ]);
  }) as typeof fetch;
  const l = await fetchLyrics({ title: "Song (Official Video)", artist: "Artist", album: "", duration: 200_000 }, fake);
  assert.equal(l.found, true);
  assert.deepEqual(l.synced, [{ time: 1000, text: "near" }]);
  assert.match(urls[0]!, /\/api\/get\?track_name=Song&artist_name=Artist&duration=200/);
  assert.match(urls[1]!, /\/api\/search\?/);
});

test("lyrics: nothing close enough is not found", async () => {
  const fake = (async (input: string | URL) =>
    String(input).includes("/api/get") ? new Response("{}", { status: 404 }) : Response.json([{ duration: 400, plainLyrics: "other" }])) as typeof fetch;
  const l = await fetchLyrics({ title: "Song", artist: "A", album: "", duration: 200_000 }, fake);
  assert.deepEqual(l, { key: "A|Song", found: false });
});

// ---- module, with a fake helper ----

function setup() {
  const sent: Record<string, unknown>[] = [];
  const events: { event: string; payload: unknown }[] = [];
  let rawState: RawState = { current: "Spotify.exe", sessions: [raw()] };
  const rawAudio: RawAudio = { volume: 0.5, mute: false, apps: [{ key: "spotify", name: "Spotify", volume: 1, active: true }] };
  const mod = createMediaModule({
    backend: () => ({
      async request<T>(cmd: Record<string, unknown>) {
        sent.push(cmd);
        if (cmd.cmd === "state") return rawState as T;
        if (cmd.cmd === "audio") return rawAudio as T;
        if (cmd.cmd === "control" && cmd.action === "next") rawState = { current: "Spotify.exe", sessions: [raw({ title: "Next song" })] };
        if (cmd.cmd === "set-volume") rawAudio.volume = cmd.volume as number;
        return null as T;
      },
      close() {},
    }),
    extract: async () => [],
    ytmConfig: path.join(tmp, "no-ytm.json"),
    openUrl: () => {},
    fetch: (async () => Response.json({ syncedLyrics: "[00:01.00] la", plainLyrics: "la" })) as typeof fetch,
  });
  const ctx: ModuleContext = {
    log: silentLogger,
    dir: path.join(tmp, String(Math.random())),
    broadcast: (event, payload) => events.push({ event, payload: structuredClone(payload) }),
    clientCount: () => 1,
  };
  fs.mkdirSync(ctx.dir, { recursive: true });
  mod.start?.(ctx);
  return { mod, sent, events };
}

test("module: state, control and its fresh state", async () => {
  const { mod, sent, events } = setup();
  const state = (await mod.handle("state", undefined)) as MediaState;
  assert.equal(state.current, "Spotify.exe");
  assert.equal(events.filter((e) => e.event === "state").length, 1);
  const after = (await mod.handle("control", { action: "next" })) as MediaState;
  assert.equal(after.sessions[0]!.title, "Next song");
  assert.deepEqual(sent.find((c) => c.cmd === "control"), { cmd: "control", session: "Spotify.exe", action: "next", value: null });
  mod.stop?.();
});

test("module: seek is clamped to the track, unknown sessions and actions are refused", async () => {
  const { mod, sent } = setup();
  await mod.handle("state", undefined);
  await mod.handle("control", { action: "seek", value: 999_999 });
  assert.equal(sent.find((c) => c.action === "seek")!.value, 200_000);
  await assert.rejects(() => Promise.resolve(mod.handle("control", { action: "seek", value: "x" })) as Promise<unknown>, /Invalid position/);
  await assert.rejects(() => Promise.resolve(mod.handle("control", { action: "rm -rf" })) as Promise<unknown>, /Unknown command/);
  await assert.rejects(() => Promise.resolve(mod.handle("control", { action: "next", session: "evil.exe" })) as Promise<unknown>, /Nothing is playing/);
  await assert.rejects(() => Promise.resolve(mod.handle("select", { session: "evil.exe" })) as Promise<unknown>, /gone/);
  mod.stop?.();
});

test("module: volume only for listed apps, in percent", async () => {
  const { mod, sent } = setup();
  await mod.handle("audio", undefined);
  const a = (await mod.handle("volume", { target: "master", volume: 30 })) as MediaAudioState;
  assert.equal(a.volume, 30);
  assert.deepEqual(sent.find((c) => c.cmd === "set-volume"), { cmd: "set-volume", target: "master", volume: 0.3, mute: null });
  await assert.rejects(() => Promise.resolve(mod.handle("volume", { target: "notepad", volume: 1 })) as Promise<unknown>, /no longer plays/);
  mod.stop?.();
});

test("module: lyrics of the current track", async () => {
  const { mod } = setup();
  await mod.handle("state", undefined);
  const l = (await mod.handle("lyrics", {})) as MediaLyrics;
  assert.equal(l.key, "Artist|Song");
  assert.deepEqual(l.synced, [{ time: 1000, text: "la" }]);
  mod.stop?.();
});
