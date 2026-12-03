import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { MediaState } from "@raidtech/protocol";
import { silentLogger } from "../src/log.ts";
import type { ModuleContext } from "../src/module.ts";
import { ArtResolver, deezerCover, downloadArt } from "../src/modules/media/artwork.ts";
import { createMediaModule } from "../src/modules/media/index.ts";
import { isSpotify, REDIRECT_URI, SpotifyClient } from "../src/modules/media/spotify.ts";
import { biggerArt, isYtm, readPluginConfig, YtmClient } from "../src/modules/media/ytm.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-links-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const dir = () => fs.mkdtempSync(path.join(tmp, "d-"));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);

function ytmConfig(plugin: object | undefined) {
  const file = path.join(dir(), "config.json");
  fs.writeFileSync(file, JSON.stringify({ plugins: plugin ? { "api-server": plugin } : {} }));
  return file;
}

type Route = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;
const fakeFetch = (route: Route) => (async (input: string | URL, init?: RequestInit) => route(new URL(String(input)), init)) as typeof fetch;

// ---- YouTube Music ----

test("YouTube Music: session id, plugin config and bigger artwork", () => {
  assert.equal(isYtm("com.github.th-ch.youtube-music"), true);
  assert.equal(isYtm("Spotify.exe"), false);
  assert.deepEqual(readPluginConfig(ytmConfig({ enabled: true, port: 1234, authStrategy: "NONE" })), { enabled: true, port: 1234, auth: "NONE" });
  assert.deepEqual(readPluginConfig(ytmConfig(undefined)), { enabled: false, port: 26538, auth: "AUTH_AT_FIRST" });
  assert.equal(readPluginConfig(path.join(tmp, "missing.json")), undefined);
  assert.equal(biggerArt("https://lh3.googleusercontent.com/abc=w120-h120-l90-rj"), "https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj");
  assert.equal(biggerArt("https://i.ytimg.com/vi/x/maxresdefault.jpg"), "https://i.ytimg.com/vi/x/maxresdefault.jpg");
});

test("YouTube Music: plugin off, then allow, volume and mute", async () => {
  const calls: string[] = [];
  let volume = 40;
  let muted = false;
  const fetchImpl = fakeFetch((url, init) => {
    calls.push(`${init?.method ?? "GET"} ${url.pathname} ${(init?.headers as Record<string, string>)?.Authorization ?? ""}`);
    if (url.pathname === "/auth/raidtech-edge-hub") return Response.json({ accessToken: "tok" });
    if ((init?.headers as Record<string, string>)?.Authorization !== "Bearer tok") return new Response("no", { status: 401 });
    if (url.pathname === "/api/v1/volume" && init?.method === "POST") {
      volume = JSON.parse(String(init.body)).volume;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/api/v1/volume") return Response.json({ state: volume, isMuted: muted });
    if (url.pathname === "/api/v1/toggle-mute") {
      muted = !muted;
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });

  const off = new YtmClient(dir(), { configFile: ytmConfig({ enabled: false }), fetch: fetchImpl });
  await off.refresh();
  assert.equal(off.link.status, "off");

  const d = dir();
  const c = new YtmClient(d, { configFile: ytmConfig({ enabled: true, port: 26538 }), fetch: fetchImpl });
  await c.refresh();
  assert.equal(c.link.status, "unauthorized");
  await c.connect();
  assert.equal(c.link.status, "ready");
  assert.deepEqual(c.volume, { volume: 40, mute: false });
  assert.match(calls.find((x) => x.includes("/auth/"))!, /^POST \/auth\/raidtech-edge-hub/);
  await c.setVolume(75, true);
  assert.equal(volume, 75);
  assert.equal(muted, true);
  await c.setVolume(undefined, true);
  assert.equal(muted, true, "already muted: no second toggle");
  // The token is kept for the next start.
  const again = new YtmClient(d, { configFile: ytmConfig({ enabled: true }), fetch: fetchImpl });
  await again.refresh();
  assert.equal(again.link.status, "ready");
});

test("YouTube Music: a plugin that always says 0 keeps the volume the Edge set", async (t) => {
  // Plugin turned on after YouTube Music started: its volume cache stays empty, GET says {0, false}.
  const fetchImpl = fakeFetch((url) => (url.pathname === "/api/v1/volume" ? Response.json({ state: 0, isMuted: false }) : new Response(null, { status: 204 })));
  const c = new YtmClient(dir(), { configFile: ytmConfig({ enabled: true, authStrategy: "NONE" }), fetch: fetchImpl });
  await c.refresh();
  assert.deepEqual(c.volume, { volume: 0, mute: false });
  await c.setVolume(60);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await c.refresh();
  assert.deepEqual(c.volume, { volume: 60, mute: false }, "the bar does not jump back to 0");
  assert.equal(c.link.message, undefined);
  t.mock.timers.tick(5000);
  await c.refresh();
  assert.equal(c.volume!.volume, 60);
  assert.equal(c.link.status, "ready");
  assert.match(c.link.message!, /restart YouTube Music/);
});

test("YouTube Music: with Exponential volume, the bar's value comes from Precise volume", async () => {
  // Bar at 50 with the cube curve: the API says 20, Precise volume saved 50.
  const file = path.join(dir(), "config.json");
  const write = (saved: number) =>
    fs.writeFileSync(file, JSON.stringify({ plugins: { "api-server": { enabled: true, authStrategy: "NONE" }, "precise-volume": { enabled: true, savedVolume: saved }, "exponential-volume": { enabled: true } } }));
  write(50);
  assert.equal(readPluginConfig(file)!.barVolume, 50);
  const c = new YtmClient(dir(), { configFile: file, fetch: fakeFetch(() => Response.json({ state: 20, isMuted: false })) });
  await c.refresh();
  assert.deepEqual(c.volume, { volume: 50, mute: false });
  write(75);
  await c.refresh();
  assert.equal(c.volume!.volume, 75);
});

test("YouTube Music: refused in its dialog", async () => {
  const c = new YtmClient(dir(), { configFile: ytmConfig({ enabled: true }), fetch: fakeFetch(() => new Response(null, { status: 403 })) });
  await c.connect();
  assert.equal(c.link.status, "unauthorized");
  assert.match(c.link.message!, /Refused/);
});

// ---- Spotify ----

test("Spotify: session ids", () => {
  assert.equal(isSpotify("Spotify.exe"), true);
  assert.equal(isSpotify("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), true);
  assert.equal(isSpotify("NotSpotify.exe"), false);
  assert.equal(REDIRECT_URI, "http://127.0.0.1:47821/m/media/spotify/callback");
});

const CLIENT = "0123456789abcdef0123456789abcdef";

function spotifySetup(opts: { premium?: boolean; linked?: boolean } = {}) {
  const d = dir();
  if (opts.linked) {
    fs.writeFileSync(path.join(d, "spotify.json"), JSON.stringify({ clientId: CLIENT }));
    fs.writeFileSync(path.join(d, "spotify-tokens.json"), JSON.stringify({ clientId: CLIENT, access: "a", refresh: "r", expires: Date.now() + 3_600_000 }));
  }
  let opened = "";
  let volume = 50;
  const fetchImpl = fakeFetch(async (url, init) => {
    if (url.href === "https://accounts.spotify.com/api/token") {
      const body = new URLSearchParams(String(init!.body));
      if (body.get("grant_type") === "authorization_code") {
        assert.equal(body.get("redirect_uri"), REDIRECT_URI);
        assert.ok(body.get("code_verifier"));
      }
      return Response.json({ access_token: "acc", refresh_token: "ref", expires_in: 3600 });
    }
    if (url.pathname === "/v1/me/player/volume") {
      if (opts.premium === false) return new Response("{}", { status: 403 });
      volume = Number(url.searchParams.get("volume_percent"));
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/v1/me/player") {
      return Response.json({
        device: { volume_percent: volume, supports_volume: true },
        item: { name: "Song", artists: [{ name: "A" }], album: { images: [{ url: "https://i.scdn.co/small", width: 64 }, { url: "https://i.scdn.co/big", width: 640 }] } },
      });
    }
    return new Response(null, { status: 404 });
  });
  const c = new SpotifyClient(d, { fetch: fetchImpl, openUrl: (u) => (opened = u) });
  return { c, d, opened: () => opened, volume: () => volume };
}

test("Spotify: unconfigured until the Client ID is set, then PKCE sign-in", async () => {
  const s = spotifySetup();
  assert.ok(fs.existsSync(path.join(s.d, "spotify.json")), "a template is written");
  await s.c.refresh();
  assert.equal(s.c.link.status, "unconfigured");
  fs.writeFileSync(path.join(s.d, "spotify.json"), JSON.stringify({ clientId: "0123456789abcdef0123456789abcdef" }));
  await s.c.refresh();
  assert.equal(s.c.link.status, "unauthorized");
  s.c.connect();
  const auth = new URL(s.opened());
  assert.equal(auth.origin + auth.pathname, "https://accounts.spotify.com/authorize");
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.equal(await s.c.callback(new URLSearchParams({ state: "wrong", code: "x" })).then((t) => /expired/.test(t)), true);
  const page = await s.c.callback(new URLSearchParams({ state: auth.searchParams.get("state")!, code: "abc" }));
  assert.match(page, /linked/);
  assert.equal(s.c.link.status, "ready");
  assert.equal(s.c.player?.image, "https://i.scdn.co/big");
  assert.deepEqual(s.c.volume, { volume: 50, mute: false });
});

test("Spotify: mute is a volume of 0 that comes back", async () => {
  const s = spotifySetup({ linked: true });
  await s.c.refresh();
  await s.c.setVolume(undefined, true);
  assert.equal(s.volume(), 0);
  assert.deepEqual(s.c.volume, { volume: 50, mute: true });
  await s.c.setVolume(undefined, false);
  assert.equal(s.volume(), 50);
});

test("Spotify: volume without Premium is an error the widget can show", async () => {
  const s = spotifySetup({ premium: false, linked: true });
  await s.c.refresh();
  await assert.rejects(() => s.c.setVolume(20));
  assert.equal(s.c.link.status, "error");
  assert.match(s.c.link.message!, /Premium/);
});

// ---- artwork ----

test("Deezer: the same track only (artist, title, length)", async () => {
  const urls: string[] = [];
  const fetchImpl = fakeFetch((url) => {
    urls.push(url.href);
    return Response.json({
      data: [
        { title: "Other", duration: 200, artist: { name: "Harry Styles" }, album: { title: "X", cover_xl: "https://x/other" } },
        { title: "As It Was", duration: 167, artist: { name: "Harry Styles" }, album: { title: "Harry's House", cover_xl: "https://x/good" } },
        { title: "As It Was (Remix)", duration: 300, artist: { name: "Harry Styles" }, album: { title: "Y", cover_xl: "https://x/remix" } },
      ],
    });
  });
  assert.equal(await deezerCover({ title: "As It Was (Official Video)", artist: "Harry Styles", album: "Harry's House", duration: 167_000 }, fetchImpl), "https://x/good");
  assert.match(decodeURIComponent(urls[0]!.replace(/\+/g, " ")), /artist:"Harry Styles" track:"As It Was"/);
  assert.equal(await deezerCover({ title: "Song", artist: "", album: "", duration: 0 }, fetchImpl), undefined, "no artist: no guess");
  assert.equal(await deezerCover({ title: "Nope", artist: "Harry Styles", album: "", duration: 0 }, fetchImpl), undefined);
});

test("artwork downloads: https PNG / JPEG only", async () => {
  const d = dir();
  const fetchImpl = fakeFetch((url) => (url.pathname === "/img" ? new Response(PNG) : new Response("<html>")));
  const file = await downloadArt("https://x/img", d, fetchImpl);
  assert.match(file!, /^[a-f0-9]{40}\.png$/);
  assert.ok(fs.existsSync(path.join(d, file!)));
  assert.equal(await downloadArt("https://x/page", d, fetchImpl), undefined);
  assert.equal(await downloadArt("http://x/img", d, fetchImpl), undefined);
  assert.equal(await downloadArt("file:///C:/secret.png", d, fetchImpl), undefined);
});

test("art resolver: first source that works, once per track", async () => {
  let found = 0;
  let asked = 0;
  const r = new ArtResolver({
    dir: dir(),
    fetch: fakeFetch((url) => (url.pathname === "/ok" ? new Response(PNG) : new Response(null, { status: 404 }))),
    colorOf: async () => "#112233",
    onFound: () => found++,
  });
  const sources = async () => {
    asked++;
    return [undefined, "https://x/missing", "https://x/ok"];
  };
  r.lookup("k", sources);
  r.lookup("k", sources);
  await r.idle();
  assert.equal(asked, 1);
  assert.equal(found, 1);
  assert.equal(r.get("k")!.color, "#112233");
  r.lookup("none", async () => ["https://x/missing"]);
  await r.idle();
  assert.equal(r.get("none"), null);
});

// ---- module ----

test("module: YouTube Music's own volume and its HD artwork on the session", async (t) => {
  const cfg = ytmConfig({ enabled: true, authStrategy: "NONE" });
  let ytmVolume = 30;
  const fetchImpl = fakeFetch((url, init) => {
    if (url.port === "26538" && url.pathname === "/api/v1/volume" && init?.method === "POST") {
      ytmVolume = JSON.parse(String(init.body)).volume;
      return new Response(null, { status: 204 });
    }
    if (url.port === "26538" && url.pathname === "/api/v1/volume") return Response.json({ state: ytmVolume, isMuted: false });
    if (url.port === "26538" && url.pathname === "/api/v1/song") return Response.json({ title: "Watson", artist: "Petite Meller", imageSrc: "https://lh3.googleusercontent.com/a=w120-h120-l90-rj" });
    if (url.hostname === "lh3.googleusercontent.com") {
      assert.match(url.href, /=w1200-h1200/);
      return new Response(PNG);
    }
    return new Response(null, { status: 404 });
  });
  const events: MediaState[] = [];
  const mod = createMediaModule({
    backend: () => ({
      async request<T>(cmd: Record<string, unknown>) {
        if (cmd.cmd === "state") {
          return {
            current: "com.github.th-ch.youtube-music",
            sessions: [{ id: "com.github.th-ch.youtube-music", app: "YouTube Music", title: "Watson", artist: "Petite Meller", album: "", status: "playing", end: 200_000, can: {} }],
          } as T;
        }
        if (cmd.cmd === "color") return "#abcdef" as T;
        return { apps: [] } as T;
      },
      close() {},
    }),
    extract: async () => [],
    ytmConfig: cfg,
    openUrl: () => {},
    fetch: fetchImpl,
  });
  const ctx: ModuleContext = { log: silentLogger, dir: dir(), broadcast: (e, p) => e === "state" && events.push(structuredClone(p as MediaState)), clientCount: () => 1 };
  mod.start?.(ctx);
  mod.onClientsChanged?.(1);
  t.after(() => {
    mod.onClientsChanged?.(0);
    mod.stop?.();
  });
  const until = async (pred: (s: MediaState) => boolean) => {
    for (let i = 0; i < 300; i++) {
      const hit = events.filter(pred).pop();
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timeout");
  };
  const ready = await until((s) => s.sessions[0]?.link?.status === "ready" && !!s.sessions[0]?.appVolume);
  assert.deepEqual(ready.sessions[0]!.appVolume, { volume: 30, mute: false });
  const hd = await until((s) => s.sessions[0]?.color === "#abcdef");
  assert.match(hd.sessions[0]!.art!, /^\/m\/media\/art\/[a-f0-9]{40}\.png$/);
  const after = (await mod.handle("app-volume", { volume: 80 })) as MediaState;
  assert.equal(ytmVolume, 80);
  assert.equal(after.sessions[0]!.appVolume!.volume, 80);
  await assert.rejects(() => Promise.resolve(mod.handle("app-volume", { volume: "loud" })) as Promise<unknown>, /Invalid volume/);
});
