// Demo stand-in for the built-in Media module: made-up tracks, artwork, lyrics, queue and mixer.
// Nothing from the PC's real players. Scripted moments: GET /m/media/demo/<name>.
"use strict";

const YTM = "com.github.th-ch.youtube-music";
const EDGE = "MSEdge";

const tracks = [
  { id: "t1", title: "Neon Tides", artist: "Halcyon Drive", album: "Afterglow City", duration: 214000, c1: "#ff5f8f", c2: "#5b3cff", c3: "#12c2e9", color: "#7a4dff" },
  { id: "t2", title: "Paper Satellites", artist: "Mira Vale", album: "Low Orbit", duration: 198000, c1: "#ffb347", c2: "#ff5e62", c3: "#2b1055", color: "#ff7a45" },
  { id: "t3", title: "Glass Harbor", artist: "The Quiet Engines", album: "Glass Harbor", duration: 241000, c1: "#43e97b", c2: "#38f9d7", c3: "#0f3443", color: "#2fd6a3" },
  { id: "t4", title: "Static Bloom", artist: "Juno Park", album: "Static Bloom", duration: 187000, c1: "#f6d365", c2: "#fda085", c3: "#3a1c71", color: "#f59e5b" },
  { id: "t5", title: "Slow Motion Skyline", artist: "Halcyon Drive", album: "Afterglow City", duration: 226000, c1: "#a18cd1", c2: "#fbc2eb", c3: "#1e1b4b", color: "#b48cf0" },
  { id: "t6", title: "Northbound", artist: "Ellis & the Lanterns", album: "Northbound", duration: 205000, c1: "#4facfe", c2: "#00f2fe", c3: "#0b1d3a", color: "#3fb6ff" },
];

// Made-up lyrics, written for this demo.
const LYRICS = {
  t1: [
    [0, ""],
    [14000, "City lights are running down the glass"],
    [18500, "Every signal fading as we pass"],
    [23000, "Hold the wheel, the night is open wide"],
    [27500, "We were born to ride the neon tide"],
    [33000, ""],
    [36000, "Radio is humming something new"],
    [40500, "Every song is sounding just like you"],
    [45000, "Turn it up and let the engine sing"],
    [49500, "Out here we don't need a single thing"],
    [55000, "Oh, the neon tide"],
    [58500, "Pulling us along tonight"],
    [62500, "Oh, the neon tide"],
    [66000, "Carry us to the other side"],
    [71000, ""],
    [74000, "Streetlights counting every mile we make"],
    [78500, "Every corner turns a new mistake"],
    [83000, "But the skyline's calling out our names"],
    [87500, "Nothing out here ever stays the same"],
    [93000, "Oh, the neon tide"],
    [96500, "Pulling us along tonight"],
    [100500, "Oh, the neon tide"],
    [104000, "Carry us to the other side"],
    [110000, ""],
  ],
  t2: [
    [0, ""],
    [9000, "Folded every wish into a plane"],
    [13500, "Threw it at the sky and watched the rain"],
    [18000, "Paper satellites above the town"],
    [22500, "Circling till the morning brings them down"],
    [28000, ""],
  ],
};

const people = { ytm: "YouTube Music", edge: "Microsoft Edge", game: "Starfall Racing", system: "System sounds" };

let idx = 0;
let playing = true;
let position = 51000;
let positionAt = Date.now();
let shuffle = false;
let repeat = "list";
let appVol = { volume: 72, mute: false };
let pinned = null;

const audio = {
  device: "Speakers (Xeneon Edge)",
  volume: 64,
  mute: false,
  apps: [
    { key: "youtube music", name: people.ytm, icon: "/m/media/demo-icon/ytm.svg", volume: 100, mute: false, active: true },
    { key: "starfall", name: people.game, icon: "/m/media/demo-icon/game.svg", volume: 58, mute: false, active: true },
    { key: "msedge", name: people.edge, icon: "/m/media/demo-icon/edge.svg", volume: 80, mute: false, active: false },
    { key: "system", name: people.system, icon: "/m/media/demo-icon/system.svg", volume: 40, mute: false, active: false },
  ],
};

let ctx;
const cur = () => tracks[idx];
const pos = () => Math.min(cur().duration, position + (playing ? Date.now() - positionAt : 0));
const can = { play: true, pause: true, next: true, previous: true, seek: true, shuffle: true, repeat: true };

function ytmSession() {
  const t = cur();
  return {
    id: YTM,
    app: people.ytm,
    icon: "/m/media/demo-icon/ytm.svg",
    title: t.title,
    artist: t.artist,
    album: t.album,
    art: `/m/media/demo-art/${t.id}.svg`,
    color: t.color,
    status: playing ? "playing" : "paused",
    duration: t.duration,
    position: pos(),
    positionAt: Date.now(),
    shuffle,
    repeat,
    can,
    audio: "youtube music",
    link: { app: "ytm", status: "ready" },
    appVolume: { ...appVol },
  };
}

function edgeSession() {
  return {
    id: EDGE,
    app: people.edge,
    icon: "/m/media/demo-icon/edge.svg",
    title: "Building a synth from scratch, part 3",
    artist: "Patch Notes",
    album: "",
    art: "/m/media/demo-art/edge.svg",
    color: "#3b82f6",
    status: "paused",
    duration: 1265000,
    position: 412000,
    positionAt: Date.now(),
    can: { ...can, shuffle: false, repeat: false },
    audio: "msedge",
  };
}

function state() {
  return { sessions: [ytmSession(), edgeSession()], current: pinned ?? YTM, pinned: !!pinned };
}

const push = () => ctx && ctx.broadcast("state", state());

function go(i) {
  idx = (i + tracks.length) % tracks.length;
  position = 0;
  positionAt = Date.now();
  push();
}

// Next track when this one ends.
setInterval(() => {
  if (playing && pos() >= cur().duration) go(idx + 1);
}, 500).unref();

const scripted = {
  "skip-to-chorus"() {
    position = 52500;
    positionAt = Date.now();
    push();
  },
};

// --- pictures ---
function cover(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs>
<linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.c1}"/><stop offset="1" stop-color="${t.c2}"/></linearGradient>
<radialGradient id="b" cx=".3" cy=".25" r=".9"><stop offset="0" stop-color="${t.c3}" stop-opacity="0"/><stop offset="1" stop-color="${t.c3}" stop-opacity=".85"/></radialGradient></defs>
<rect width="600" height="600" fill="url(#a)"/><rect width="600" height="600" fill="url(#b)"/>
<circle cx="300" cy="330" r="150" fill="#fff" fill-opacity=".14"/><circle cx="300" cy="330" r="96" fill="#fff" fill-opacity=".18"/>
<g stroke="#fff" stroke-opacity=".35" stroke-width="6" fill="none">${[0, 1, 2, 3, 4].map((k) => `<path d="M0 ${470 + k * 26} Q150 ${440 + k * 26} 300 ${470 + k * 26} T600 ${470 + k * 26}"/>`).join("")}</g>
<text x="44" y="78" font-family="Segoe UI, sans-serif" font-size="34" font-weight="700" fill="#fff" fill-opacity=".9" letter-spacing="6">${t.artist.toUpperCase().replace(/&/g, "&amp;")}</text></svg>`;
}
const edgeArt = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#0f172a"/><g stroke="#38bdf8" stroke-width="8" fill="none"><path d="M40 200 Q100 80 160 200 T280 200 T400 200 T520 200 T640 200"/></g><g fill="#1e293b">${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<rect x="${60 + k * 66}" y="260" width="50" height="70" rx="6"/>`).join("")}</g></svg>`;
const icons = {
  ytm: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#ff1e1e"/><circle cx="32" cy="32" r="15" fill="none" stroke="#fff" stroke-width="3"/><path d="M28 25l11 7-11 7z" fill="#fff"/></svg>`,
  edge: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="e" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#36c5f0"/><stop offset="1" stop-color="#1a73e8"/></linearGradient></defs><circle cx="32" cy="32" r="30" fill="url(#e)"/><path d="M14 36c0-12 9-20 20-20 10 0 16 7 16 13H24c0 8 7 12 14 12 4 0 8-1 11-3-3 7-10 11-17 11-11 0-18-6-18-13z" fill="#fff" fill-opacity=".9"/></svg>`,
  game: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="14" fill="#f59e0b"/><path d="M32 12l5 13h14l-11 8 4 14-12-8-12 8 4-14-11-8h14z" fill="#fff"/></svg>`,
  system: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="14" fill="#475569"/><path d="M16 26h8l10-8v28l-10-8h-8z" fill="#fff"/><path d="M40 24c3 2 5 5 5 8s-2 6-5 8" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`,
};

const mod = {
  info: { id: "media", name: "Media", version: "0.1.0" },
  start(c) {
    ctx = c;
  },
  onClientsChanged(n) {
    if (n > 0) {
      push();
      ctx.broadcast("audio", audio);
    }
  },
  handle(action, payload) {
    payload = payload || {};
    switch (action) {
      case "state":
        return state();
      case "audio":
        return audio;
      case "control": {
        const a = payload.action;
        if (a === "toggle") {
          position = pos();
          positionAt = Date.now();
          playing = !playing;
        } else if (a === "play" || a === "pause") {
          position = pos();
          positionAt = Date.now();
          playing = a === "play";
        } else if (a === "next") go(idx + 1);
        else if (a === "previous") go(pos() > 3000 ? idx : idx - 1);
        else if (a === "seek") {
          position = payload.value;
          positionAt = Date.now();
        } else if (a === "shuffle") shuffle = typeof payload.value === "boolean" ? payload.value : !shuffle;
        else if (a === "repeat") repeat = payload.value || "none";
        push();
        return state();
      }
      case "select":
        pinned = payload.session;
        push();
        return state();
      case "volume": {
        const t = payload.target === "master" ? audio : audio.apps.find((x) => x.key === payload.target);
        if (t) {
          if (typeof payload.volume === "number") t.volume = Math.round(payload.volume);
          if (typeof payload.mute === "boolean") t.mute = payload.mute;
        }
        ctx.broadcast("audio", audio);
        return audio;
      }
      case "app-volume":
        if (typeof payload.volume === "number") appVol.volume = Math.round(payload.volume);
        if (typeof payload.mute === "boolean") appVol.mute = payload.mute;
        push();
        return state();
      case "lyrics": {
        const t = cur();
        const l = LYRICS[t.id];
        return l
          ? { key: `${t.artist}|${t.title}`, found: true, synced: l.map(([time, text]) => ({ time, text })) }
          : { key: `${t.artist}|${t.title}`, found: false };
      }
      case "queue":
        return {
          session: YTM,
          items: tracks.map((t, i) => ({ id: t.id, title: t.title, artist: t.artist, duration: t.duration, art: `/m/media/demo-art/${t.id}.svg`, current: i === idx })),
          canPlay: true,
          canRemove: true,
        };
      case "queue-play":
        go(payload.index);
        return mod.handle("queue");
      case "queue-remove":
        return mod.handle("queue");
      case "playlists":
        return { session: YTM, items: [] };
      case "connect":
      case "playlist-play":
        return null;
      case "settings":
        return {
          settings: { ytmPreciseVolume: null, ytmExponentialVolume: null },
          effective: { ytmPreciseVolume: false, ytmExponentialVolume: false },
          detected: { ytmPreciseVolume: false, ytmExponentialVolume: false },
        };
      default:
        return null;
    }
  },
  http(sub, _req, res) {
    let m = /^\/demo-art\/(\w+)\.svg$/.exec(sub);
    if (m) {
      const t = tracks.find((x) => x.id === m[1]);
      res.writeHead(200, { "content-type": "image/svg+xml" });
      res.end(t ? cover(t) : edgeArt);
      return true;
    }
    m = /^\/demo-icon\/(\w+)\.svg$/.exec(sub);
    if (m && icons[m[1]]) {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      res.end(icons[m[1]]);
      return true;
    }
    m = /^\/demo\/([\w-]+)$/.exec(sub);
    if (m && scripted[m[1]]) {
      scripted[m[1]]();
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
      return true;
    }
    return false;
  },
};
module.exports = { default: mod };
