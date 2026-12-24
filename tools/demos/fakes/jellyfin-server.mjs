// A made-up Jellyfin server: invented films, series and albums, drawn posters, two players that obey. Used by
// apps/hub/test/jellyfin.test.ts and to look at EdgeFin without anyone's library.
//
//   node tools/demos/fakes/jellyfin-server.mjs [--port 8097] [--signed-in <hub home>] [--shim <dir>] [--media <dir>]
//
// --signed-in writes modules-data/jellyfin/account.json in a dev hub's home: EdgeFin opens signed in.
// --shim makes <dir> look like a running Jellyfin MPV Shim (RAIDTECH_SHIM_DIR=<dir> for the hub).
// --media draws a 3 min film in <dir> once (ffmpeg) and serves it for every item, so EdgeFin can play on its own
// screen: as a file, converted (HLS) for "Paper Planets", another sound track or drawn subtitles, unreadable for "Low
// Tide" (EdgeFin then asks for it converted).
// While it runs: /demo/approve (Quick Connect), /demo/stop, /demo/play?id=…&player=0|1&at=<s>, /demo/players?n=0..2,
// /demo/down?on=1 (every answer fails), /demo/revoke (the token no longer works), /demo/quick?on=0.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const T = 10_000;
const MIN = 60_000 * T;
export const TOKEN = "fake-token";
export const USER = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";
export const uid = (n) => crypto.createHash("md5").update(`raidtech-${n}`).digest("hex");

// ---- Library ----

const FILMS = [
  ["The Lighthouse at Vell", 2023, 118, 7.8, ["Mystery", "Drama"], "PG-13"],
  ["Orbit Eleven", 2024, 134, 8.1, ["Science fiction"], "PG-13"],
  ["Salt and Thunder", 2021, 107, 6.9, ["Adventure"], "PG"],
  ["A Quiet Kind of Fire", 2020, 96, 7.2, ["Drama"], "R"],
  ["Paper Planets", 2022, 88, 7.5, ["Animation", "Family"], "G"],
  ["Night Bus to Marrow", 2019, 101, 6.4, ["Thriller"], "R"],
  ["The Cartographer's Daughter and the Very Long Way Back Home", 2018, 142, 7.9, ["Adventure", "Family"], "PG"],
  ["Low Tide", 2025, 92, undefined, ["Crime"], "R"],
  ["Greenhouse", 2024, 111, 7.0, ["Horror"], "R"],
  ["Second Sun", 2017, 126, 6.6, ["Science fiction"], "PG-13"],
  ["The Tin Orchestra", 2023, 99, 7.4, ["Comedy", "Music"], "PG"],
  ["Hollow Mile", 2021, 115, 7.1, ["Western"], "R"],
];
const SERIES = [
  ["Harbor Nine", 2022, 2, 8, ["The Long Night", "Undertow", "A Lamp Left On", "Cold Berth", "The Harbormaster", "Slack Water", "Ten Knots", "Landfall"]],
  ["Station Meridian", 2024, 1, 6, ["Arrival", "Drift", "The Ninth Bell", "Static", "Someone in the Garden", "Meridian"]],
  ["Small Fires", 2021, 3, 6, ["Kindling", "Smoke", "Backdraft", "Ash", "Embers", "Rain"]],
];
const ALBUMS = [
  ["Glass Weather", "Mira Oslen", 2023, ["Opening Sky", "Cirrus", "Barometer", "Glass Weather", "Petrichor", "Last Light"]],
  ["Night Shift Radio", "The Tin Orchestra", 2021, ["Dial Tone", "Two A.M.", "Static Love", "Sign-Off"]],
];

function library() {
  const items = new Map();
  const add = (i) => (items.set(i.Id, i), i);
  const pics = (n, thumb = true) => ({ ImageTags: { Primary: `p${n}`, ...(thumb ? { Thumb: `t${n}` } : {}) }, BackdropImageTags: [`b${n}`] });
  const user = (o = {}) => ({ PlaybackPositionTicks: 0, Played: false, IsFavorite: false, ...o });
  FILMS.forEach(([Name, ProductionYear, min, CommunityRating, Genres, OfficialRating], n) =>
    add({
      Id: uid(`film${n}`),
      Type: "Movie",
      Name,
      ProductionYear,
      RunTimeTicks: min * MIN,
      CommunityRating,
      Genres,
      OfficialRating,
      Overview:
        n % 2
          ? "A crew of five keeps an old relay alive at the edge of the map, until it answers a call nobody remembers making."
          : "On an island the ferries stopped serving, a keeper's nephew finds eleven years of letters, all addressed to him, all dated next winter. He has until the first storm to work out who is still writing them, and why the lamp only turns when nobody is watching.",
      UserData: user(n === 1 ? { PlaybackPositionTicks: 41 * MIN, PlayedPercentage: 30.6 } : n === 4 ? { Played: true } : n === 6 ? { PlaybackPositionTicks: 96 * MIN, PlayedPercentage: 67 } : {}),
      Chapters: [0, 14, 33, 52, 71, 95].filter((m) => m < min).map((m, k) => ({ StartPositionTicks: m * MIN, Name: ["Opening", "The letter", "Low water", "The keeper", "Storm", "Morning"][k] })),
      ...pics(n),
    }),
  );
  SERIES.forEach(([Name, ProductionYear, seasons, count, names], n) => {
    const SeriesId = uid(`series${n}`);
    let left = 0;
    for (let s = 1; s <= seasons; s++) {
      const SeasonId = uid(`season${n}-${s}`);
      add({ Id: SeasonId, Type: "Season", Name: `Season ${s}`, IndexNumber: s, SeriesId, SeriesName: Name, SeriesPrimaryImageTag: `s${n}`, UserData: user(), ImageTags: {} });
      for (let e = 1; e <= count; e++) {
        const Played = n === 0 ? s === 1 || e < 3 : false;
        if (!Played) left++;
        add({
          Id: uid(`ep${n}-${s}-${e}`),
          Type: "Episode",
          Name: names[(e - 1 + (s - 1) * 2) % names.length],
          SeriesId,
          SeriesName: Name,
          SeasonId,
          SeriesPrimaryImageTag: `s${n}`,
          IndexNumber: e,
          ParentIndexNumber: s,
          ProductionYear: ProductionYear + s - 1,
          RunTimeTicks: (44 + e) * MIN,
          Overview: "The night watch changes, and with it the story of what came in on the last tide.",
          ImageTags: { Primary: `e${n}${s}${e}` },
          ParentBackdropItemId: SeriesId,
          ParentBackdropImageTags: [`s${n}`],
          UserData: user({ Played, ...(n === 2 && s === 1 && e === 1 ? { PlaybackPositionTicks: 12 * MIN, PlayedPercentage: 26 } : {}) }),
          Chapters: [0, 2, 16, 30].map((m, k) => ({ StartPositionTicks: m * MIN, Name: `Chapter ${k + 1}` })),
        });
      }
    }
    add({ Id: SeriesId, Type: "Series", Name, ProductionYear, CommunityRating: 8.2 - n / 2, Genres: ["Drama", "Mystery"], OfficialRating: "TV-14", Overview: "A port that never quite closes, and the people who keep it open.", IsFolder: true, UserData: user({ UnplayedItemCount: left }), ImageTags: { Primary: `s${n}`, Thumb: `s${n}` }, BackdropImageTags: [`s${n}`] });
  });
  ALBUMS.forEach(([Name, AlbumArtist, ProductionYear, songs], n) => {
    const AlbumId = uid(`album${n}`);
    add({ Id: AlbumId, Type: "MusicAlbum", Name, AlbumArtist, ProductionYear, IsFolder: true, UserData: user(), ImageTags: { Primary: `m${n}` } });
    songs.forEach((s, k) => add({ Id: uid(`song${n}-${k}`), Type: "Audio", Name: s, Album: Name, AlbumId, AlbumPrimaryImageTag: `m${n}`, Artists: [AlbumArtist], IndexNumber: k + 1, RunTimeTicks: (3 + (k % 3)) * MIN, UserData: user(), ImageTags: {}, ParentId: AlbumId }));
  });
  return items;
}
const VIEWS = [
  { Id: uid("lib-films"), Name: "Films", CollectionType: "movies", Type: "CollectionFolder" },
  { Id: uid("lib-series"), Name: "Series", CollectionType: "tvshows", Type: "CollectionFolder" },
  { Id: uid("lib-music"), Name: "Music", CollectionType: "music", Type: "CollectionFolder" },
];
const STREAMS = [
  { Type: "Video", Index: 0, DisplayTitle: "1080p HEVC HDR" },
  { Type: "Audio", Index: 1, DisplayTitle: "English - Dolby Digital+ 5.1 - Default" },
  { Type: "Audio", Index: 2, DisplayTitle: "French - AAC stereo" },
  { Type: "Audio", Index: 3, DisplayTitle: "Director's commentary - English" },
  { Type: "Subtitle", Index: 4, DisplayTitle: "English - SUBRIP" },
  { Type: "Subtitle", Index: 5, DisplayTitle: "French - Forced - PGSSUB" },
  { Type: "Subtitle", Index: 6, DisplayTitle: "French - PGSSUB" },
];

// ---- What is played on EdgeFin's own screen ----

const MEDIA_S = 180;
/** A made-up film: the file, and the same cut in parts. */
export function drawMedia(dir) {
  const film = path.join(dir, "film.mp4");
  if (fs.existsSync(path.join(dir, "main.m3u8"))) return dir;
  fs.mkdirSync(path.join(dir, "hls1", "main"), { recursive: true });
  const ff = (...a) => {
    const r = spawnSync("ffmpeg", ["-y", "-v", "error", ...a], { cwd: dir, stdio: ["ignore", "inherit", "inherit"] });
    if (r.status !== 0) throw new Error("ffmpeg failed");
  };
  ff("-f", "lavfi", "-i", `gradients=s=1280x536:r=24:d=${MEDIA_S}:c0=0x12263e:c1=0xe28454:c2=0x1c4a60:n=3:speed=0.02`, "-f", "lavfi", "-i", `sine=f=196:d=${MEDIA_S}`, "-af", "volume=0.05", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "96", "-c:a", "aac", "-movflags", "+faststart", film);
  ff("-i", "film.mp4", "-c", "copy", "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4", "-hls_fmp4_init_filename", "-1.mp4", "-hls_segment_filename", "hls1/main/%d.mp4", "main.m3u8");
  return dir;
}
const TEXT = "WEBVTT\n\n" + Array.from({ length: 45 }, (_, n) => `00:0${Math.floor((n * 4) / 60)}:${String((n * 4) % 60).padStart(2, "0")}.500 --> 00:0${Math.floor((n * 4 + 3) / 60)}:${String((n * 4 + 3) % 60).padStart(2, "0")}.500\n${n % 2 ? "The lamp only turns when nobody is watching." : "Keep the light on until I am back."}\n`).join("\n");

// ---- Pictures: a sky, a sun and three ridges, drawn from the picture's tag ----

function png(w, h, pixel) {
  const row = 1 + w * 3;
  const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x / w, y / h), y * row + 1 + x * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + body.length);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), 4 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const SKIES = [
  [[18, 38, 62], [226, 132, 84]],
  [[12, 20, 44], [92, 120, 186]],
  [[34, 62, 68], [214, 190, 132]],
  [[56, 22, 34], [232, 110, 70]],
  [[28, 74, 96], [240, 196, 120]],
  [[20, 22, 34], [120, 84, 130]],
];
const drawn = new Map();
function picture(tag, w, h) {
  const key = `${tag}-${w}x${h}`;
  if (drawn.has(key)) return drawn.get(key);
  const s = crypto.createHash("md5").update(tag).digest();
  const [top, low] = SKIES[s[0] % SKIES.length];
  const sun = [0.25 + s[1] / 512, 0.28 + s[2] / 900, 0.1 + s[3] / 2600];
  const ratio = w / h;
  const buf = png(w, h, (x, y) => {
    for (let k = 2; k >= 0; k--) {
      const ridge = 0.62 + k * 0.13 + Math.sin(x * ratio * (3 + s[4 + k] / 60) + s[7 + k]) * 0.05 + Math.sin(x * ratio * 9 + s[10 + k]) * 0.014;
      if (y > ridge) return top.map((c) => Math.round(c * (0.85 - k * 0.28)));
    }
    if (Math.hypot((x - sun[0]) * ratio, y - sun[1]) < sun[2]) return low.map((c) => Math.min(255, c + 60));
    const t = Math.min(1, y / 0.75);
    return top.map((c, n) => Math.round(c + (low[n] - c) * t * t));
  });
  drawn.set(key, buf);
  return buf;
}

// ---- Server ----

export async function startFakeJellyfin({ port = 0, version = "10.11.4", shimDevice = "fake-shim-device", media } = {}) {
  const items = library();
  // Everything lasts as long as the film drawn.
  if (media)
    for (const i of items.values()) {
      if (!i.RunTimeTicks) continue;
      const k = (MEDIA_S * 1000 * T) / i.RunTimeTicks;
      i.RunTimeTicks *= k;
      if (i.UserData) i.UserData.PlaybackPositionTicks *= k;
      i.Chapters?.forEach((c) => (c.StartPositionTicks *= k));
    }
  const bytes = media ? undefined : Buffer.from("0123456789".repeat(100));
  const log = [];
  let approved = false;
  let down = false;
  let quick = true;
  let token = TOKEN;
  const player = (n, DeviceId, DeviceName, Client) => ({ n, Id: uid(`session${n}`), DeviceId, DeviceName, Client, item: undefined, at: 0, since: Date.now(), paused: false, volume: 70, muted: false, audio: 1, sub: 4, visible: true });
  const players = [player(0, "fake-tv-device", "Living room TV", "Jellyfin Android TV"), player(1, shimDevice, "XENEON-RIG", "Jellyfin MPV Shim")];
  const pos = (p) => (p.paused ? p.at : p.at + (Date.now() - p.since) * T);
  const put = (p, at, paused = p.paused) => Object.assign(p, { at: Math.max(0, at), since: Date.now(), paused });
  const start = (p, id, at = 0) => (Object.assign(p, { item: items.get(id) }), put(p, at, false));
  const segments = (i) => (i.Type === "Episode" ? [{ Type: "Intro", StartTicks: 60_000 * T, EndTicks: 150_000 * T }, { Type: "Outro", StartTicks: i.RunTimeTicks - 2 * MIN, EndTicks: i.RunTimeTicks - 1000 * T }] : []);
  const session = (p) => ({
    Id: p.Id,
    DeviceId: p.DeviceId,
    DeviceName: p.DeviceName,
    Client: p.Client,
    UserName: "Voyager",
    SupportsRemoteControl: true,
    SupportedCommands: ["SetVolume", "Mute", "Unmute", "ToggleMute", "SetAudioStreamIndex", "SetSubtitleStreamIndex", "MoveUp", "Select", "Back", "ToggleFullscreen"],
    NowPlayingItem: p.item && { ...p.item, Chapters: undefined, UserData: undefined, MediaStreams: p.item.Type === "Audio" ? [] : STREAMS },
    NowPlayingQueue: p.item ? [{ Id: p.item.Id }] : [],
    PlayState: { PositionTicks: p.item ? pos(p) : undefined, CanSeek: !!p.item, IsPaused: p.paused, IsMuted: p.muted, VolumeLevel: p.volume, AudioStreamIndex: p.audio, SubtitleStreamIndex: p.sub, PlayMethod: "DirectPlay" },
  });
  const page = (list, q) => {
    const from = Number(q.get("startIndex") ?? 0);
    return { Items: list.slice(from, from + Number(q.get("limit") ?? 1000)), TotalRecordCount: list.length, StartIndex: from };
  };
  const all = () => [...items.values()];
  const nextUp = (seriesId) => SERIES.map((_, n) => uid(`series${n}`)).filter((s) => !seriesId || s === seriesId).map((s) => all().find((i) => i.Type === "Episode" && i.SeriesId === s && !i.UserData.Played)).filter(Boolean);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const q = url.searchParams;
    let body = "";
    for await (const d of req) body += d;
    const json = (v, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(v === undefined ? "" : JSON.stringify(v));
    };
    const r = url.pathname;
    if (r.startsWith("/demo/")) {
      const what = r.slice(6);
      if (what === "approve") approved = true;
      if (what === "stop") players.forEach((p) => (p.item = undefined));
      if (what === "play") start(players[Number(q.get("player") ?? 0)], q.get("id") ?? uid("ep0-2-3"), Number(q.get("at") ?? 0) * 1000 * T);
      if (what === "players") players.forEach((p, n) => (p.visible = n < Number(q.get("n"))));
      if (what === "down") down = q.get("on") === "1";
      if (what === "revoke") token = "another";
      if (what === "quick") quick = q.get("on") !== "0";
      return json({ ok: true });
    }
    if (down) return json({}, 503);
    log.push({ method: req.method, route: r, query: Object.fromEntries(q), body: body && JSON.parse(body), auth: req.headers.authorization });
    if (r === "/System/Info/Public") return json({ ServerName: "Attic", Version: version, Id: uid("server") });
    if (r === "/QuickConnect/Initiate") return quick ? json({ Code: "428913", Secret: "quick-secret", Authenticated: false }) : json("Quick connect is disabled", 401);
    if (r === "/QuickConnect/Connect") return q.get("secret") === "quick-secret" ? json({ Authenticated: approved }) : json({}, 404);
    if (r === "/Users/AuthenticateWithQuickConnect") return approved ? json({ AccessToken: token, User: { Id: USER, Name: "Voyager" } }) : json({}, 401);
    if (!req.headers.authorization?.includes(`Token="${token}"`)) return json({}, 401);

    let m;
    if (r === "/Sessions") return json(players.filter((p) => p.visible).map(session));
    if (r === "/Sessions/Logout") return json(undefined, 204);
    if (!r.startsWith("/Sessions/Playing") && (m = /^\/Sessions\/(\w+)\/(.+)$/.exec(r))) {
      const p = players.find((x) => x.Id === m[1]);
      if (!p) return json({}, 404);
      if (m[2] === "Playing") {
        if (q.get("playCommand") !== "PlayLast" && q.get("playCommand") !== "PlayNext") start(p, q.get("itemIds"), Number(q.get("startPositionTicks") ?? 0));
        return json(undefined, 204);
      }
      if (m[2] === "Command") {
        const c = JSON.parse(body);
        const a = c.Arguments ?? {};
        if (c.Name === "SetVolume") p.volume = Number(a.Volume);
        if (c.Name === "Mute") p.muted = true;
        if (c.Name === "Unmute") p.muted = false;
        if (c.Name === "SetAudioStreamIndex") p.audio = Number(a.Index);
        if (c.Name === "SetSubtitleStreamIndex") p.sub = Number(a.Index);
        return json(undefined, 204);
      }
      const c = m[2].replace("Playing/", "");
      if (c === "Pause") put(p, pos(p), true);
      if (c === "Unpause") put(p, pos(p), false);
      if (c === "Seek") put(p, Number(q.get("seekPositionTicks")));
      if (c === "Stop") p.item = undefined;
      return json(undefined, 204);
    }
    // Played on EdgeFin's own screen.
    if ((m = /^\/Items\/(\w+)\/PlaybackInfo$/.exec(r))) {
      const i = items.get(m[1]);
      const b = JSON.parse(body);
      const audio = b.AudioStreamIndex ?? 1;
      const sub = b.SubtitleStreamIndex ?? 4;
      const music = i.Type === "Audio";
      const convert = !b.EnableDirectPlay || i.Name === "Paper Planets" || (!music && (audio !== 1 || sub > 4));
      const route = `/${music ? "audio" : "videos"}/${i.Id.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-")}/master.m3u8`;
      return json({
        PlaySessionId: `play-${log.length}`,
        MediaSources: [
          {
            Id: i.Id,
            SupportsDirectPlay: !convert,
            TranscodingUrl: convert ? `${route}?DeviceId=x&MediaSourceId=${i.Id}&ApiKey=${token}&VideoCodec=h264` : undefined,
            DefaultAudioStreamIndex: 1,
            DefaultSubtitleStreamIndex: music ? undefined : 4,
            MediaStreams: music ? [{ Type: "Audio", Index: 1, DisplayTitle: "FLAC - Stereo" }] : STREAMS.map((s) => ({ ...s, IsTextSubtitleStream: s.Index === 4 })),
          },
        ],
      });
    }
    if (r.startsWith("/Sessions/Playing")) {
      const b = JSON.parse(body);
      const i = items.get(b.ItemId);
      if (r.endsWith("Stopped") && i?.UserData) Object.assign(i.UserData, b.PositionTicks > i.RunTimeTicks * 0.9 ? { Played: true, PlaybackPositionTicks: 0 } : { PlaybackPositionTicks: b.PositionTicks, PlayedPercentage: (b.PositionTicks / i.RunTimeTicks) * 100 });
      return json(undefined, 204);
    }
    if (r === "/Videos/ActiveEncodings") return json(undefined, 204);
    if (/^\/Videos\/\w+\/\w+\/Subtitles\/4\/0\/Stream\.vtt$/.test(r)) {
      res.writeHead(200, { "Content-Type": "text/vtt" });
      return res.end(TEXT);
    }
    if ((m = /^\/(?:Videos|Audio)\/(\w+)\/stream$/.exec(r))) {
      const all = items.get(m[1]).Name === "Low Tide" ? Buffer.from("not a film") : (bytes ?? fs.readFileSync(path.join(media, "film.mp4")));
      const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
      const from = Number(part?.[1] ?? 0);
      const to = Math.min(all.length - 1, part?.[2] ? Number(part[2]) : all.length - 1);
      res.writeHead(part ? 206 : 200, { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Length": to - from + 1, ...(part ? { "Content-Range": `bytes ${from}-${to}/${all.length}` } : {}) });
      return res.end(all.subarray(from, to + 1));
    }
    if ((m = /^\/(?:videos|audio)\/[\w-]+\/(.+)$/.exec(r))) {
      const keyed = (f) => `${f}?ApiKey=${token}&runtimeTicks=0`;
      if (m[1].endsWith(".m3u8")) {
        res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl" });
        if (m[1] === "master.m3u8") return res.end(`#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,CODECS="avc1.640020,mp4a.40.2"\n${keyed("main.m3u8")}\n`);
        if (!media) return res.end(`#EXTM3U\n#EXT-X-MAP:URI="${keyed("hls1/main/-1.mp4")}"\n#EXTINF:4,\n${keyed("hls1/main/0.mp4")}\n#EXT-X-ENDLIST\n`);
        return res.end(
          fs
            .readFileSync(path.join(media, "main.m3u8"), "utf8")
            .replace(/URI="[^"]+"/, `URI="${keyed("hls1/main/-1.mp4")}"`)
            .replace(/^(?:hls1\/main\/)?(\d+\.mp4)$/gm, (_x, f) => keyed(`hls1/main/${f}`)),
        );
      }
      res.writeHead(200, { "Content-Type": "video/mp4" });
      if (!media) return res.end(bytes);
      const f = path.join(media, "hls1", "main", path.basename(m[1]));
      return res.end(fs.readFileSync(fs.existsSync(f) ? f : path.join(media, path.basename(m[1]))));
    }
    if (r === "/UserViews") return json({ Items: VIEWS });
    if (r === "/UserItems/Resume") return json({ Items: all().filter((i) => i.UserData.PlaybackPositionTicks) });
    if (r === "/Shows/NextUp") return json({ Items: nextUp(q.get("seriesId")).filter((i) => q.get("enableResumable") !== "false" || !i.UserData.PlaybackPositionTicks) });
    if (r === "/Items/Latest") {
      const type = { [VIEWS[0].Id]: "Movie", [VIEWS[1].Id]: "Series", [VIEWS[2].Id]: "MusicAlbum" }[q.get("parentId")];
      return json(all().filter((i) => i.Type === type).reverse());
    }
    if (r === "/Items") {
      const types = q.get("includeItemTypes")?.split(",");
      let list = all().filter((i) => (types ? types.includes(i.Type) : i.ParentId === q.get("parentId")));
      if (types && all().some((i) => i.ParentId === q.get("parentId"))) list = list.filter((i) => i.ParentId === q.get("parentId"));
      const term = q.get("searchTerm")?.toLowerCase();
      if (term) list = list.filter((i) => i.Name.toLowerCase().includes(term));
      if (q.get("filters") === "IsUnplayed") list = list.filter((i) => !i.UserData.Played);
      const by = q.get("sortBy") ?? "";
      if (by.startsWith("SortName")) list.sort((a, b) => a.Name.localeCompare(b.Name));
      if (by.startsWith("ProductionYear")) list.sort((a, b) => b.ProductionYear - a.ProductionYear);
      return json(page(list, q));
    }
    if ((m = /^\/Shows\/(\w+)\/(Seasons|Episodes)$/.exec(r))) return json({ Items: all().filter((i) => i.SeriesId === m[1] && i.Type === m[2].slice(0, -1) && (!q.get("seasonId") || i.SeasonId === q.get("seasonId"))) });
    if ((m = /^\/MediaSegments\/(\w+)$/.exec(r))) return json({ Items: segments(items.get(m[1]) ?? {}) });
    if ((m = /^\/(UserPlayedItems|UserFavoriteItems)\/(\w+)$/.exec(r))) {
      const i = items.get(m[2]);
      if (!i) return json({}, 404);
      i.UserData[m[1] === "UserPlayedItems" ? "Played" : "IsFavorite"] = req.method === "POST";
      return json(i.UserData);
    }
    if ((m = /^\/Items\/(\w+)\/Images\/(\w+)$/.exec(r))) {
      const tall = /^[ps]/.test(q.get("tag") ?? "") && m[2] === "Primary";
      const square = /^m/.test(q.get("tag") ?? "");
      const w = Math.min(Number(q.get("maxWidth") ?? 320), 960);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(picture(q.get("tag") ?? "x", w, Math.round(square ? w : tall ? w * 1.5 : (w * 9) / 16)));
    }
    if ((m = /^\/Items\/(\w+)$/.exec(r))) {
      const i = items.get(m[1]);
      return i ? json({ ...i, MediaStreams: i.Type === "Audio" ? [] : STREAMS }) : json({}, 404);
    }
    json({}, 404);
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${server.address().port}`, log, players, approve: () => (approved = true), revoke: () => (token = "another"), down: (v) => (down = v), start: (n, id, seconds = 0) => start(players[n], id, seconds * 1000 * T), close: () => new Promise((ok) => (server.close(ok), server.closeAllConnections())) };
}

/** Makes `dir` look like a running Jellyfin MPV Shim's: its settings, and the port a second start would wake. */
export async function startFakeShim(dir, { deviceId = "fake-shim-device" } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "conf.json"), JSON.stringify({ client_uuid: deviceId, player_name: "XENEON-RIG", mpv_ext: false, svp_enable: false }));
  const said = [];
  const lock = path.join(dir, "instance.lock");
  const server = net.createServer((s) => {
    s.on("error", () => {});
    s.on("data", (d) => {
      const text = d.toString().trim();
      if (!text.startsWith("JMS1shimword")) return s.end("NO\n");
      said.push(text.replace("JMS1shimword", "").trim() || "SHOW");
      s.end("JMS1 OK\n");
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  fs.writeFileSync(lock, `${server.address().port}\nshimword\n`);
  return { said, close: () => (fs.rmSync(lock, { force: true }), new Promise((ok) => server.close(ok))) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const jf = await startFakeJellyfin({ port: Number(arg("--port") ?? 8097), media: arg("--media") && drawMedia(path.resolve(arg("--media"))) });
  const home = arg("--signed-in");
  if (home) {
    const dir = path.join(home, "modules-data", "jellyfin");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "account.json"), JSON.stringify({ deviceId: "raidtech-edge-demo", server: { name: "Attic", url: jf.url, version: "10.11.4" }, token: TOKEN, userId: USER, user: "Voyager" }));
  }
  if (arg("--shim")) await startFakeShim(arg("--shim"));
  jf.start(0, uid("ep0-2-3"), 45);
  console.log(`Fake Jellyfin on ${jf.url}`);
}
