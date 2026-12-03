import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { MediaPlaylists, MediaQueue } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { ModuleContext } from "../src/module.ts";
import { createMediaModule } from "../src/modules/media/index.ts";
import { parseLength, parseSpotifyPlaylists, parseSpotifyQueue, parseYtmQueue, pickImage, ThumbRegistry } from "../src/modules/media/queue.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-queue-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const runs = (...t: string[]) => ({ runs: t.map((text) => ({ text })) });
const thumbs = (id: string) => ({ thumbnails: [60, 120, 544].map((w) => ({ url: `https://lh3.googleusercontent.com/${id}=w${w}-h${w}`, width: w })) });
const ytmItem = (videoId: string, title: string, artist: string, length: string, selected = false, wrapped = false) => {
  const r = { title: runs(title), shortBylineText: runs(artist), lengthText: runs(length), videoId, selected, thumbnail: thumbs(videoId) };
  return wrapped ? { playlistPanelVideoWrapperRenderer: { primaryRenderer: { playlistPanelVideoRenderer: r }, counterpart: [] } } : { playlistPanelVideoRenderer: r };
};
const YTM_QUEUE = {
  items: [ytmItem("aaaaaaaaaaa", "One", "A", "3:10"), ytmItem("bbbbbbbbbbb", "Two", "B", "1:02:03", true, true), ytmItem("ccccccccccc", "Three", "C", "x"), { other: {} }],
  autoPlaying: true,
};

test("lengths and image sizes", () => {
  assert.equal(parseLength("3:25"), 205_000);
  assert.equal(parseLength("1:02:03"), 3_723_000);
  assert.equal(parseLength("live"), 0);
  assert.equal(pickImage([{ url: "s", width: 60 }, { url: "m", width: 120 }, { url: "l", width: 544 }], 100), "m");
  assert.equal(pickImage([{ url: "s", width: 60 }], 100), "s");
  assert.equal(pickImage([{ url: "x" }], 100), "x");
  assert.equal(pickImage([], 100), undefined);
});

test("YouTube Music's queue: both renderer shapes, the current track, junk skipped", () => {
  const q = parseYtmQueue(YTM_QUEUE);
  assert.deepEqual(
    q.map((x) => [x.id, x.title, x.artist, x.duration, !!x.current]),
    [
      ["aaaaaaaaaaa", "One", "A", 190_000, false],
      ["bbbbbbbbbbb", "Two", "B", 3_723_000, true],
      ["ccccccccccc", "Three", "C", 0, false],
    ],
  );
  assert.equal(q[0]!.art, "https://lh3.googleusercontent.com/aaaaaaaaaaa=w120-h120");
  assert.deepEqual(parseYtmQueue(null), []);
});

test("Spotify's queue and playlists", () => {
  const img = [{ url: "https://i.scdn.co/image/big", width: 640 }, { url: "https://i.scdn.co/image/small", width: 64 }, { url: "https://i.scdn.co/image/mid", width: 300 }];
  const q = parseSpotifyQueue({
    currently_playing: { uri: "spotify:track:1", name: "Now", artists: [{ name: "A" }, { name: "B" }], duration_ms: 1000, album: { images: img } },
    queue: [{ uri: "spotify:episode:2", name: "Pod", show: { name: "Show" }, duration_ms: 2000, images: img }, { name: "no uri" }],
  });
  assert.deepEqual(q, [
    { id: "spotify:track:1", title: "Now", artist: "A, B", duration: 1000, art: "https://i.scdn.co/image/mid", current: true },
    { id: "spotify:episode:2", title: "Pod", artist: "Show", duration: 2000, art: "https://i.scdn.co/image/mid" },
  ]);
  const p = parseSpotifyPlaylists({
    items: [
      { id: "37i9dQZF1DXcBWIGoYBM5M", name: "Today's Top Hits", owner: { display_name: "Spotify" }, tracks: { total: 50 }, images: img },
      { id: "../../evil", name: "x" },
      { id: "4uLU6hMCjMI75M1A2tKUQC", name: "Mine", items: { total: 3 }, images: null },
    ],
  });
  assert.deepEqual(p, [
    { id: "37i9dQZF1DXcBWIGoYBM5M", name: "Today's Top Hits", owner: "Spotify", tracks: 50, art: "https://i.scdn.co/image/mid" },
    { id: "4uLU6hMCjMI75M1A2tKUQC", name: "Mine", tracks: 3 },
  ]);
});

test("thumbnail proxy: players' image hosts only, images only", async () => {
  const r = new ThumbRegistry((async (u: string | URL) =>
    String(u).endsWith("/page") ? new Response("<html>", { headers: { "content-type": "text/html" } }) : new Response(Buffer.from([1, 2, 3]), { headers: { "content-type": "image/jpeg" } })) as typeof fetch);
  const p = r.register("https://lh3.googleusercontent.com/abc=w120")!;
  assert.match(p, /^\/m\/media\/thumbs\/[a-f0-9]{24}$/);
  assert.deepEqual((await r.get(p.split("/").pop()!))!.body, Buffer.from([1, 2, 3]));
  assert.equal(r.register("https://evil.example/x.jpg"), undefined);
  assert.equal(r.register("http://i.scdn.co/x"), undefined);
  assert.equal(r.register("file:///C:/x"), undefined);
  assert.equal(await r.get(r.register("https://i.scdn.co/page")!.split("/").pop()!), undefined);
  assert.equal(await r.get("0".repeat(24)), undefined);
});

test("module: YouTube Music's queue, jump to a track and remove one, with checks", async (t) => {
  const cfg = path.join(tmp, "ytm.json");
  fs.writeFileSync(cfg, JSON.stringify({ plugins: { "api-server": { enabled: true, authStrategy: "NONE" } } }));
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.port !== "26538") return new Response(null, { status: 404 });
    if (u.pathname === "/api/v1/volume") return Response.json({ state: 50, isMuted: false });
    if (u.pathname.startsWith("/api/v1/queue")) {
      if (init?.method && init.method !== "GET") calls.push(`${init.method} ${u.pathname} ${init.body ?? ""}`);
      return init?.method && init.method !== "GET" ? new Response(null, { status: 204 }) : Response.json(YTM_QUEUE);
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const mod = createMediaModule({
    backend: () => ({
      async request<T>(cmd: Record<string, unknown>) {
        if (cmd.cmd === "state") {
          return { current: "com.github.th-ch.youtube-music", sessions: [{ id: "com.github.th-ch.youtube-music", app: "YouTube Music", title: "Two", artist: "B", status: "playing", end: 1000, can: {} }] } as T;
        }
        return { apps: [] } as T;
      },
      close() {},
    }),
    extract: async () => [],
    ytmConfig: cfg,
    openUrl: () => {},
    fetch: fetchImpl,
  });
  const ctx: ModuleContext = { log: silentLogger, dir: fs.mkdtempSync(path.join(tmp, "m-")), broadcast: () => {}, clientCount: () => 1 };
  mod.start?.(ctx);
  mod.onClientsChanged?.(1);
  t.after(() => {
    mod.onClientsChanged?.(0);
    mod.stop?.();
  });
  const handle = (a: string, p?: unknown) => Promise.resolve(mod.handle(a, p));
  // Linked a moment after the start (the link is read every second).
  let q: MediaQueue | undefined;
  for (let i = 0; i < 40 && !q; i++) {
    q = (await handle("queue").catch(() => undefined)) as MediaQueue | undefined;
    if (!q) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(q, "queue once linked");
  assert.equal(q.items.length, 3);
  assert.equal(q.items[1]!.current, true);
  assert.match(q.items[0]!.art!, /^\/m\/media\/thumbs\//);
  assert.deepEqual([q.canPlay, q.canRemove], [true, true]);

  await handle("queue-play", { index: 2, id: "ccccccccccc" });
  assert.deepEqual(calls, ['PATCH /api/v1/queue {"index":2}']);
  await handle("queue-remove", { index: 0, id: "aaaaaaaaaaa" });
  assert.equal(calls[1], "DELETE /api/v1/queue/0 ");
  await assert.rejects(handle("queue-play", { index: 0, id: "bbbbbbbbbbb" }), /changed/);
  await assert.rejects(handle("queue-play", { index: -1, id: "x" }), /changed/);
  await assert.rejects(handle("queue-play", { index: 99, id: undefined }), /changed/);
  await assert.rejects(handle("playlists"), /does not share/);
  assert.equal(calls.length, 2);
});

test("module: Spotify's playlists, and only those can be started", async (t) => {
  const d = fs.mkdtempSync(path.join(tmp, "s-"));
  const CLIENT = "0123456789abcdef0123456789abcdef";
  fs.writeFileSync(path.join(d, "spotify.json"), JSON.stringify({ clientId: CLIENT }));
  fs.writeFileSync(path.join(d, "spotify-tokens.json"), JSON.stringify({ clientId: CLIENT, access: "a", refresh: "r", expires: Date.now() + 3_600_000 }));
  const played: unknown[] = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.pathname === "/v1/me/player") return Response.json({ device: { volume_percent: 50, supports_volume: true }, item: { name: "Song", artists: [{ name: "A" }] } });
    if (u.pathname === "/v1/me/playlists") return Response.json({ items: [{ id: "37i9dQZF1DXcBWIGoYBM5M", name: "Hits", tracks: { total: 5 } }] });
    if (u.pathname === "/v1/me/player/queue") return Response.json({ currently_playing: { uri: "spotify:track:1", name: "Song", artists: [{ name: "A" }] }, queue: [] });
    if (u.pathname === "/v1/me/player/play") {
      played.push(JSON.parse(String(init!.body)));
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const mod = createMediaModule({
    backend: () => ({
      async request<T>(cmd: Record<string, unknown>) {
        if (cmd.cmd === "state") return { current: "Spotify.exe", sessions: [{ id: "Spotify.exe", app: "Spotify", title: "Song", artist: "A", status: "playing", end: 1000, can: {} }] } as T;
        return { apps: [] } as T;
      },
      close() {},
    }),
    extract: async () => [],
    ytmConfig: path.join(tmp, "none.json"),
    openUrl: () => {},
    fetch: fetchImpl,
  });
  mod.start?.({ log: silentLogger, dir: d, broadcast: () => {}, clientCount: () => 1 });
  mod.onClientsChanged?.(1);
  t.after(() => {
    mod.onClientsChanged?.(0);
    mod.stop?.();
  });
  const handle = (a: string, p?: unknown) => Promise.resolve(mod.handle(a, p));
  let lists: MediaPlaylists | undefined;
  for (let i = 0; i < 40 && !lists; i++) {
    lists = (await handle("playlists").catch(() => undefined)) as MediaPlaylists | undefined;
    if (!lists) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(lists);
  assert.deepEqual(lists.items, [{ id: "37i9dQZF1DXcBWIGoYBM5M", name: "Hits", tracks: 5 }]);
  const q = (await handle("queue")) as MediaQueue;
  assert.deepEqual([q.items.length, q.canPlay, q.canRemove], [1, false, false]);
  await assert.rejects(handle("queue-play", { index: 0, id: "spotify:track:1" }), /does not allow/);
  await assert.rejects(handle("playlist-play", { id: "somethingElse123" }), /Unknown playlist/);
  await handle("playlist-play", { id: "37i9dQZF1DXcBWIGoYBM5M" });
  assert.deepEqual(played, [{ context_uri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M" }]);
});
