// Records the README demos from headless Edge through the DevTools protocol (screencast frames + taps). See README.md.
//   node record.mjs shot   -> one screenshot after setup (shot.png)
//   node record.mjs        -> frames/ + frames.txt (ffconcat with real durations)
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, "..", "..", ".demo", "out"); // frames, shots and videos land here (git-ignored)
fs.mkdirSync(WORK, { recursive: true });
const HUB = `http://localhost:${process.env.DEMO_PORT || 47830}`; // another session may be recording: give both ports
const CDP = process.env.DEMO_CDP_PORT || 9333;
const [W, H] = (process.env.SIZE || "2560x720").split("x").map(Number);
const scenario = process.argv[2] ?? "edgecord";
const mode = process.argv[3] ?? "record";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = path.join(WORK, "profile");
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // the last take's browser may still be closing
const edge = spawn("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", [
  "--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  "--hide-scrollbars", "--force-device-scale-factor=1", "--no-first-run", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); if (targets.some((t) => t.type === "page")) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
const handlers = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  else if (m.method) handlers.get(m.method)?.(m.params);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id;
  waiting.set(i, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
  ws.send(JSON.stringify({ id: i, method, params }));
});
const js = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
if (scenario === "all") await send("Page.addScriptToEvaluateOnNewDocument", { source: fs.readFileSync(path.join(HERE, "fake-update.js"), "utf8") });
await send("Page.navigate", { url: `${HUB}/m/ui/index.html` });

async function waitFor(sel, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // "css::text": the first element matching css whose text contains text (case ignored).
    const [css, text] = sel.split("::");
    const r = await js(`(() => { const t = ${JSON.stringify(text ?? null)}; const el = t === null ? document.querySelector(${JSON.stringify(css)}) : [...document.querySelectorAll(${JSON.stringify(css)})].find((e) => e.getBoundingClientRect().width && (e.innerText ?? e.textContent ?? "").toLowerCase().includes(t.toLowerCase())); if (!el) return null; const b = el.getBoundingClientRect(); return b.width ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null; })()`);
    if (r) return r;
    await sleep(150);
  }
  throw new Error(`not found: ${sel}`);
}

// A finger: a soft circle that presses in and fades where the screen is touched.
const TAP_CSS = `.demo-tap{position:fixed;z-index:99999;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.28);border:2px solid rgba(255,255,255,.75);pointer-events:none;animation:demo-tap .55s ease-out forwards}@keyframes demo-tap{0%{transform:scale(.55);opacity:0}25%{transform:scale(.8);opacity:1}100%{transform:scale(1.25);opacity:0}}`;
async function tap(sel) {
  const p = await waitFor(sel);
  await js(`(() => { if (!document.getElementById("demo-tap-css")) { const s = document.createElement("style"); s.id = "demo-tap-css"; s.textContent = ${JSON.stringify(TAP_CSS)}; document.head.appendChild(s); } const d = document.createElement("div"); d.className = "demo-tap"; d.style.left = "${p.x}px"; d.style.top = "${p.y}px"; document.body.appendChild(d); setTimeout(() => d.remove(), 700); })()`);
  await sleep(120);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
  await sleep(90);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
}
const demo = (name) => fetch(`${HUB}/m/discord/demo/${name}`);
const game = (name) => fetch(`http://localhost:47841/${name}`);
const css = (text) => js(`(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(text)}; document.head.appendChild(s); })()`);

// A finger that stays down: press (optionally hold), move along a path, lift.
const FINGER_CSS = `.demo-finger{position:fixed;z-index:99999;width:60px;height:60px;margin:-30px 0 0 -30px;border-radius:50%;background:rgba(255,255,255,.3);border:2px solid rgba(255,255,255,.8);pointer-events:none;transition:opacity .25s,transform .25s}`;
const finger = (x, y, show) => js(`(() => { if (!document.getElementById("demo-finger-css")) { const s = document.createElement("style"); s.id = "demo-finger-css"; s.textContent = ${JSON.stringify(FINGER_CSS)}; document.head.appendChild(s); } let d = document.querySelector(".demo-finger"); if (!d) { d = document.createElement("div"); d.className = "demo-finger"; d.style.opacity = "0"; d.style.transform = "scale(.6)"; document.body.appendChild(d); } d.style.left = "${x}px"; d.style.top = "${y}px"; ${show === undefined ? "" : show ? 'requestAnimationFrame(() => { d.style.opacity = "1"; d.style.transform = "scale(1)"; });' : 'd.style.opacity = "0"; d.style.transform = "scale(1.3)"; setTimeout(() => d.remove(), 300);'} })()`);
async function drag(fromSel, to, { hold = 0, ms = 900 } = {}) {
  const a = await waitFor(fromSel);
  const b = typeof to === "string" ? await waitFor(to) : typeof to === "function" ? to(a) : to;
  await finger(a.x, a.y, true);
  await sleep(150);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: a.x, y: a.y, button: "left", buttons: 1, clickCount: 1 });
  if (hold) await sleep(hold);
  const steps = Math.max(8, Math.round(ms / 30));
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    const x = a.x + (b.x - a.x) * e, y = a.y + (b.y - a.y) * e;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
    await finger(x, y);
    await sleep(ms / steps);
  }
  await sleep(250);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", buttons: 0, clickCount: 1 });
  await finger(b.x, b.y, false);
}
const longPress = (sel, ms = 750) => drag(sel, (a) => a, { hold: ms, ms: 60 });
const media = (name) => fetch(`${HUB}/m/media/demo/${name}`);
const swap = (name) => fetch(`${HUB}/m/cockpitswap/demo/${name}`);
const step = (id, name) => fetch(`${HUB}/m/${id}/demo/${name}`); // an Edge's fake hub part
// What the Xeneon shows while CockpitSwap stepped aside: a plain stand-in for the other app's own window, and the
// hub's strip (24 px, a grip) on the dock's side, drawn like AsideStrip in EdgeScreen.cs.
const ASIDE_HTML = `<style>#demo-aside{position:fixed;inset:0;z-index:9000;background:#070b10;opacity:0;transition:opacity .35s;display:grid;place-items:center;font:500 26px "Segoe UI Variable Display","Segoe UI",sans-serif;color:#5f6b78}#demo-aside.on{opacity:1}#demo-aside .strip{position:absolute;left:0;top:0;bottom:0;width:24px}#demo-aside .strip::after{content:"";position:absolute;left:9px;top:50%;width:6px;height:96px;margin-top:-48px;border-radius:3px;background:rgba(236,238,243,.59)}</style><div class="strip"></div><div>Spooner Systems, in its own window</div>`;
async function still(file) {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(path.dirname(path.join(WORK, file)), { recursive: true });
  fs.writeFileSync(path.join(WORK, file), Buffer.from(data, "base64"));
}
const scenarios = {
  all: {
    async setup() {
      await tap('.dock-btn[aria-label="Home"]');
    },
    async run(at) {
      // Media
      await at(2.6); await tap('.dock-btn[aria-label="Media"]');
      await at(3.4); await media("skip-to-chorus");
      await at(4.4); await tap('.media-tab[aria-label="Lyrics"]');
      await at(8.6); await tap('.media-tab[aria-label="Queue"]');
      await at(10.4); await tap(".media-q-row strong::Glass Harbor");
      await at(12.6); await tap('.media-tab[aria-label="Volume mixer"]');
      await at(14.0); await drag('.media-fader[aria-label="Starfall Racing"]', (a) => ({ x: a.x, y: a.y + 120 }), { ms: 900 });
      await at(16.0); await tap('.media-strip-mute[aria-label="Mute Microsoft Edge"]');
      await at(17.8); await tap('button[aria-label="Close"]');
      await at(18.8); await tap('.media-tab[aria-label="Players"]');
      await at(21.2); await tap('.media-panel-close[aria-label="Close"]');
      // Apps: favorite, drag, done
      await at(22.2); await tap('.dock-btn[aria-label="Apps"]');
      await at(23.6); await tap(".launcher-btn::Arrange");
      await at(25.0); await tap('.tile[data-id="calculatrice"] [aria-label="Add to favorites"]');
      await at(26.6); await drag('.tile[data-id="parametres"]', '.tile[data-id="explorateur-de-fichiers"]', { ms: 1300 });
      await at(29.4); await tap(".launcher-btn::Done");
      // System, Edges, Store
      await at(30.8); await tap('.dock-btn[aria-label="System"]');
      await at(33.6); await tap('.dock-btn[aria-label="Edges"]');
      await at(36.4); await tap('.dock-btn[aria-label="Store"]');
      await at(38.6); await tap("button::Styles");
      // The dock: long press, move an app, OK
      await at(41.6); await tap('.dock-btn[aria-label="Home"]');
      await at(43.0); await longPress('.dock-btn[aria-label="Store"]');
      await at(44.4); await drag('.dock-btn[aria-label="Store"]', '.dock-btn[aria-label="Media"]', { ms: 900 });
      await at(46.4); await tap(".dock-done");
      // Control panel: update, language
      await at(47.8); await tap(".dock-foot");
      await at(49.4); await tap(".hub-panel-btn::Check for updates");
      await at(53.2); await tap(".hub-panel-btn::Update to");
      await at(62.4); await tap(".dock-foot");
      await at(64.0); await tap('.hub-seg button::Français');
      await at(66.6); await tap('.hub-seg button::English');
      await at(68.6); await tap(".hub-panel-close");
      await at(71.0);
    },
  },  stock: {
    async setup() {
      await tap('.dock-btn[aria-label="Home"]');
    },
    async run(at) {
      await at(2.8); await tap('.dock-btn[aria-label="Media"]');
      await at(4.4); await media("skip-to-chorus");
      await at(5.2); await tap('.media-tab[aria-label="Lyrics"]');
      await at(10.4); await tap('.media-tab[aria-label="Queue"]');
      await at(13.0); await tap(".media-q-row strong::Glass Harbor");
      await at(16.0); await tap('.media-tab[aria-label="Volume mixer"]');
      await at(20.0); await tap('.media-panel-close[aria-label="Close"], button[aria-label="Close"]');
      await at(21.0); await tap('.dock-btn[aria-label="Apps"]');
      await at(24.0); await tap('.dock-btn[aria-label="System"]');
      await at(28.0); await tap('.dock-btn[aria-label="Home"]');
      await at(31.5);
    },
  },
  edgecord: {
    async setup() {
      await js(`localStorage.setItem("raidtech:discord.soundFavorites", JSON.stringify(["g1:1", "g1:2", "g1:3", "g1:4"]))`);
      await tap('.dock-btn[aria-label="EdgeCord"]');
      await waitFor(".dc-person");
    },
    async run(at) {
      await at(2.2); await demo("msg-milo");
      await at(4.0); await tap('.dc-keys .dc-key[aria-label="Mic"]');
      await at(5.6); await tap('.dc-keys .dc-key[aria-label="Muted"]');
      await at(7.0); await demo("join-noor");
      // Hold a picture: muted for us, then heard again; a volume profile; a favorite sound.
      await at(8.4); await longPress(".dc-person:nth-child(4) .dc-person-pic", 800);
      await at(11.2); await longPress(".dc-person:nth-child(4) .dc-person-pic", 800);
      await at(13.6); await tap(".dc-profiles .dc-chip::Game");
      await at(15.4); await tap('.dc-key[aria-label="Applause"]');
      // Favorite friends: where they are, one comes to voice; then the bell, cleared.
      await at(17.0); await tap(".dc-seg button:nth-child(2)");
      await at(18.2); await tap(".dc-server");
      await at(20.2); await demo("friend-ines");
      await at(22.8); await tap(".dc-popup .dc-icon-btn");
      await at(23.2); await demo("dm-lina");
      await at(24.6); await tap("button:has(.dc-badge-count)");
      await at(26.6); await tap(".dc-sheet button::Clear all");
      await at(28.2); await tap(".dc-seg button:nth-child(1)");
      await at(29.4); await tap('.dock-btn[aria-label="Home"]');
      await at(31.2); await demo("channel-open");
      await at(34.6); await tap("button[aria-label='Close']:not([inert] *):not([aria-hidden=true] *)");
      await at(35.6); await demo("ring");
      await at(38.6); await demo("ring-stop");
      await at(39.8); await demo("dm-lina");
      await at(42.0); await tap(".hisl::Lina");
      await at(45.0);
    },
  },
  raiderflare: {
    async setup() {
      await demo("leave");
      await tap('.dock-btn[aria-label="RaiderFlare"]');
      await waitFor("button::Flashlight");
    },
    async run(at) {
      await at(1.5); game("fire");
      await at(4.0); game("hit");
      await at(6.6); await tap("button::Flashlight");
      await at(8.0); game("reload");
      await at(9.6); await tap(".ar-wheel g::Thank");
      await at(11.6); await tap("button::Map conditions");
      await at(14.0); await tap("button.ar-dest::Dam Battlegrounds");
      await at(16.4); await tap("button::ARC here");
      await at(19.4); await tap("button.ar-arc::Bastion");
      await at(23.0); await tap("button::Coming up");
      await at(24.4); await tap("button::See the map");
      await at(28.4); await tap('.dock-btn[aria-label="Home"]');
      await at(29.0); game("heal");
      await at(32.5);
    },
  },
  flaresync: {
    async setup() {
      await tap('.dock-btn[aria-label="RaiderFlare"]');
      await sleep(1500);
      await tap("button::FlareSync");
      await sleep(2500);
      await tap(".fs-nav .ar-dest::Home");
    },
    async run(at) {
      const nav = (s) => tap(`.fs-nav .ar-dest::${s}`);
      await at(1.8); await nav("Needed items");
      await at(4.0); await tap("button::Where to find");
      await at(6.8); await tap("button::Where to find");
      await at(7.4); await nav("Quests");
      await at(9.6); await nav("Projects");
      await at(11.8); await nav("Research");
      await at(14.0); await nav("Upgrades");
      await at(16.2); await nav("Stash");
      await at(18.4); await nav("Raids");
      await at(20.8); await nav("Home");
      await at(23.0);
    },
  },
  page: {
    // Stills: PAGE = dock label to open, PROBE = what follows, "|" between: a selector to tap, ">dir/name.png" a picture
    // taken now, "@<edge id>/<step>" a step of its fake hub part.
    async setup() {
      if (process.env.PAGE) await tap(`.dock-btn[aria-label="${process.env.PAGE}"]`);
      await sleep(2500);
      if (process.env.PROBE) for (const s of process.env.PROBE.split("|")) {
        if (s.startsWith(">")) await still(s.slice(1));
        else if (s.startsWith("@")) await step(...s.slice(1).split("/"));
        else await tap(s);
        await sleep(s.startsWith(">") ? 100 : 2200);
      }
    },
    async run() {},
  },
  // CockpitSwap: the tap that hands the Xeneon over, a stand-in for the other app's window (never its real look), the
  // strip on the dock's side and the swipe that brings Raidtech Edge back. Stills: STATE=ready|running|missing|floating.
  cockpitswap: {
    async setup() {
      await swap(process.env.STATE || "ready");
      await tap('.dock-btn[aria-label="CockpitSwap"]');
    },
    async run(at) {
      await at(1.4); await tap("button::Start Spooner Systems");
      await at(3.4);
      await js(`(() => { const o = document.createElement("div"); o.id = "demo-aside"; o.innerHTML = ${JSON.stringify(ASIDE_HTML)}; document.body.appendChild(o); requestAnimationFrame(() => o.classList.add("on")); })()`);
      await at(6.6); await drag("#demo-aside .strip", (a) => ({ x: a.x + 220, y: a.y }), { ms: 700 });
      await js(`(() => { const o = document.getElementById("demo-aside"); o.classList.remove("on"); setTimeout(() => o.remove(), 400); })()`);
      await swap("back");
      await at(9.6);
    },
  },
  // DiverLink: a made-up war. The fronts, the dispatches, the settings, then its pop-ups over the home screen.
  diverlink: {
    async setup() {
      await tap('.dock-btn[aria-label="DiverLink"]');
      await waitFor(".dl-front");
    },
    async run(at) {
      await at(3.0); await tap(".dl-tabs button::Dispatches");
      await at(6.0); await tap('.dl-icon-btn[aria-label="Settings"]');
      await at(8.4); await tap(".dl-tabs button::War");
      await at(10.0); await tap('.dock-btn[aria-label="Home"]');
      await at(11.2); await step("helldivers", "defense");
      await at(14.8); await step("helldivers", "liberated");
      await at(18.4);
    },
  },
  // Captuwured: a clip, an enlarged screenshot, a capture opened, then a clip saved by a hotkey while another view is shown.
  captuwured: {
    async setup() {
      await tap('.dock-btn[aria-label="Captuwured"]');
      await waitFor(".cu-tile");
    },
    async run(at) {
      await at(1.6); await tap(".cu-act::Clip");
      await at(5.0); await tap(".cu-factor::×2");
      await at(8.4); await tap(".cu-tile:nth-child(3)");
      await at(11.0); await tap(".cu-btn::Close");
      await at(12.4); await tap('.dock-btn[aria-label="Home"]');
      await at(13.8); await step("captuwured", "clip");
      await at(17.6);
    },
  },
  // EdgeFin: the home page, the library, a film played on the Xeneon itself, then the TV's remote and its island.
  edgefin: {
    async setup() {
      await tap('.dock-btn[aria-label="EdgeFin"]');
      await tap('.jf-seg button::Home');
      await waitFor(".jf-card-pic img");
    },
    async run(at) {
      await at(2.4); await tap(".jf-seg button::Library");
      await at(4.8); await tap(".jf-card-open::Salt and Thunder");
      await at(7.0); await tap(".jf-player");
      await at(8.4); await tap(".jf-server::This screen");
      await at(9.6); await tap(".jf-actions .jf-btn.primary");
      await at(12.6); await tap(".jf-film-tap");
      await at(16.0); await tap('.jf-key[aria-label="Leave full screen"]');
      await at(17.6); await tap('.jf-key[aria-label="Stop"]');
      await at(18.6); await tap(".jf-player");
      await at(19.8); await tap(".jf-server::Living room TV");
      await at(21.2); await tap(".jf-seg button::Now playing");
      await at(23.4); await tap(".jf-skip");
      await at(25.6); await tap('.dock-btn[aria-label="Home"]');
      await at(29.4);
    },
  },
  rfprobe: {
    async setup() {
      await tap('.dock-btn[aria-label="RaiderFlare"]');
      await tap("button::Map conditions");
      await sleep(2500);
      if (process.env.PROBE) for (const s of process.env.PROBE.split("|")) { await tap(s); await sleep(2000); }
    },
    async run() {},
  },
  hub: {
    async setup() {
      await tap('.dock-btn[aria-label="Home"]');
    },
    async run(at) {
      await at(2.6); await tap('.dock-btn[aria-label="Edges"]');
      await at(5.2); await tap(process.env.EDGE_TILE || "button::EdgeCord");
      await at(8.2); await tap('.dock-btn[aria-label="RaiderFlare"]');
      await at(9.0); game("fire");
      await at(10.6); game("hit");
      await at(12.4); await tap('.dock-btn[aria-label="Store"]');
      await at(15.6); await tap('.dock-btn[aria-label="Home"]');
      await at(18.5);
    },
  },
};
const sc = scenarios[scenario];

// Setup (not recorded): hide the cursor and the PC's own music, open the starting page, let pictures load.
await waitFor('.dock-btn[aria-label="Home"]');
await css(process.env.REAL_MEDIA ? "*{cursor:none!important}.now-playing{display:none!important}" : "*{cursor:none!important}");
await sleep(1500);
await sc.setup();
await sleep(2500);

if (mode === "debug") {
  console.log(await js(`[...document.querySelectorAll("button,[role=button],[aria-label]")].filter((e) => e.getBoundingClientRect().width).map((e) => e.tagName + "." + e.className + " | " + (e.getAttribute("aria-label") || (e.innerText || "").replace(/\\s+/g, " ").slice(0, 40))).join("\\n")`));
}
if (mode !== "record") {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(WORK, process.env.OUT || `${scenario}-shot.png`), Buffer.from(data, "base64"));
} else {
  const dir = path.join(WORK, `frames-${scenario}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const frames = [];
  handlers.set("Page.screencastFrame", (p) => {
    const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(dir, file), Buffer.from(p.data, "base64"));
    frames.push({ file, t: p.metadata.timestamp });
    send("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
  });
  await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  const t0 = Date.now();
  await sc.run(async (s) => { const wait = t0 + s * 1000 - Date.now(); if (wait > 0) await sleep(wait); });
  await send("Page.stopScreencast");
  await sleep(300);
  // ffconcat: each frame lasts until the next one (frames can arrive slightly out of order).
  frames.sort((a, b) => a.t - b.t);
  const end = frames[frames.length - 1].t + 0.5;
  const lines = ["ffconcat version 1.0"];
  frames.forEach((f, i) => lines.push(`file 'frames-${scenario}/${f.file}'`, `duration ${((frames[i + 1]?.t ?? end) - f.t).toFixed(4)}`));
  lines.push(`file 'frames-${scenario}/${frames[frames.length - 1].file}'`);
  fs.writeFileSync(path.join(WORK, `frames-${scenario}.txt`), lines.join("\n"));
  console.log(`${frames.length} frames over ${(end - frames[0].t).toFixed(1)} s`);
}

ws.close();
edge.kill();
process.exit(0);
