// Demo stand-in for Captuwured's hub part: made-up captures of games that do not exist, nothing recorded, no pipe.
// The pictures are EdgeStart's made-up art (art/<key>.png, copied by setup.ps1).
// Driven by the recorder: GET /m/captuwured/demo/<clip|failed|plain|closed|open|start|nogame|game|old|new>.
// "plain": the next enlarged screenshot stays at the normal size. "old": a Captuwured without the enlarged ones.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const GAMES = [
  ["orbit", "Hollow Orbit", "clip", 60],
  ["ember", "Ember Tide", "screenshot"],
  ["glass", "Glasswing Rally", "clip", 30],
  ["cobalt", "Cobalt Drift", "clip", 60],
  ["lantern", "Lantern Courier", "screenshot"],
  ["derby", "Skyforge Derby", "clip", 45],
  ["carto", "Neon Cartographer", "clip", 60],
  ["harbor", "Quiet Harbor", "screenshot"],
];
const two = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
const art = new Map();
let last = 0;
const capture = ([key, game, kind, s], minutesAgo = 0) => {
  const media = ++last;
  art.set(media, key);
  return { media, kind, game, taken_at: stamp(new Date(Date.now() - minutesAgo * 60_000)), duration_ms: s ? s * 1000 : null, favourite: false };
};

let ctx;
let link = "open";
let factors = [2, 3, 4];
let plain = false;
let status = { running: true, error: null, game: "Hollow Orbit", recording: true, seconds: 60 };
let recent = GAMES.slice(1).map((g, n) => capture(g, 40 + n * 1300)).reverse().sort((a, b) => (a.taken_at < b.taken_at ? 1 : -1));
const state = () => (link === "open" ? { link, status, factors, recent, pictures: "/m/captuwured/pic" } : { link, status: null, factors: [], recent: [], pictures: "" });
const changed = () => ctx?.broadcast("changed", state());
const save = (kind) => {
  const c = capture(["orbit", "Hollow Orbit", kind, kind === "clip" ? 60 : undefined]);
  recent = [c, ...recent].slice(0, 12);
  ctx?.broadcast("saved", c);
  changed();
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = {
  info: { id: "captuwured", name: "Captuwured", version: "1.1.0" },
  start(c) {
    ctx = c;
  },
  async handle(action, payload) {
    if (action === "state") return state();
    await wait(600);
    if (action === "clip" || action === "screenshot") save(action);
    if (action === "hotsample") {
      // As the app: the order is taken at once, the picture comes later.
      setTimeout(() => {
        if (plain) ctx?.broadcast("not-enlarged", null);
        plain = false;
        save("screenshot");
      }, 1200);
    }
    if (action === "recording") {
      status = { ...status, recording: !!payload?.on };
      changed();
    }
    return null;
  },
  http(sub, _req, res) {
    const pic = /^\/pic\/(?:thumb|large)\/(\d+)\/\d+$/.exec(sub);
    if (pic) {
      if (!art.has(Number(pic[1]))) return false;
      res.writeHead(200, { "content-type": "image/png" });
      res.end(fs.readFileSync(path.join(__dirname, "art", `${art.get(Number(pic[1]))}.png`)));
      return true;
    }
    const m = /^\/demo\/(\w+)$/.exec(sub);
    if (!m) return false;
    if (m[1] === "clip") save("clip");
    if (m[1] === "failed") ctx?.broadcast("failed", { message: "The disk is full" });
    if (m[1] === "closed" || m[1] === "open") {
      link = m[1];
      changed();
    }
    if (m[1] === "plain") plain = true;
    if (m[1] === "old" || m[1] === "new") {
      factors = m[1] === "old" ? [] : [2, 3, 4];
      changed();
    }
    if (m[1] === "nogame" || m[1] === "game") {
      status = { ...status, game: m[1] === "game" ? "Hollow Orbit" : null };
      changed();
    }
    if (m[1] === "start") {
      status = { ...status, recording: true };
      changed();
    }
    res.end("ok");
    return true;
  },
};
