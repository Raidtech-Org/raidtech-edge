// Records the EdgeStart README demo and screenshots from headless Edge over the DevTools protocol.
//   node record.mjs demo    -> frames-edgestart/ + frames-edgestart.txt (ffconcat with real durations)
//   node record.mjs shots   -> shots/*.png (each view lying, the sheet, Settings, Console keys, standing)
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, "..", "..", "..", ".demo", "out");
fs.mkdirSync(WORK, { recursive: true });
const HUB = "http://localhost:47830";
let W = 2560, H = 720;
const mode = process.argv[2] ?? "demo";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = path.join(WORK, "profile");
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // the last take's browser may still be closing
const edge = spawn("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", [
  "--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  "--hide-scrollbars", "--force-device-scale-factor=1", "--no-first-run", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch("http://127.0.0.1:9333/json/list")).json(); if (targets.some((t) => t.type === "page")) break; } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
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
const size = (w, h) => { W = w; H = h; return send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); };

await send("Page.enable");
await size(W, H);
await send("Page.navigate", { url: `${HUB}/m/ui/index.html` });

/** "css::text": the first visible element matching css whose text or aria-label contains text. "css@n": the nth. */
async function waitFor(sel, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const [css0, text] = sel.split("::");
    const [css, nth] = css0.split("@");
    const r = await js(`(() => { const t = ${JSON.stringify(text ?? null)}; const all = [...document.querySelectorAll(${JSON.stringify(css)})].filter((e) => e.getBoundingClientRect().width); const el = t === null ? all[${Number(nth ?? 0)}] : all.find((e) => ((e.innerText ?? "") + " " + (e.getAttribute("aria-label") ?? "")).toLowerCase().includes(t.toLowerCase())); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (r) return r;
    await sleep(150);
  }
  throw new Error(`not found: ${sel}`);
}

const TAP_CSS = `.demo-tap{position:fixed;z-index:99999;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.28);border:2px solid rgba(255,255,255,.75);pointer-events:none;animation:demo-tap .55s ease-out forwards}@keyframes demo-tap{0%{transform:scale(.55);opacity:0}25%{transform:scale(.8);opacity:1}100%{transform:scale(1.25);opacity:0}}`;
async function tap(sel, show = mode === "demo") {
  const p = await waitFor(sel);
  if (show) await js(`(() => { if (!document.getElementById("demo-tap-css")) { const s = document.createElement("style"); s.id = "demo-tap-css"; s.textContent = ${JSON.stringify(TAP_CSS)}; document.head.appendChild(s); } const d = document.createElement("div"); d.className = "demo-tap"; d.style.left = "${p.x}px"; d.style.top = "${p.y}px"; document.body.appendChild(d); setTimeout(() => d.remove(), 700); })()`);
  await sleep(show ? 120 : 0);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(90);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
}
const css = (text) => js(`(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(text)}; document.head.appendChild(s); })()`);
const settle = async (ms = 1500) => { await sleep(ms); await js(`document.getAnimations().forEach((a) => { try { a.finish(); } catch {} })`); await sleep(200); };
async function pickView(name) {
  await tap(".ep-gear", false);
  await waitFor(".ep-card");
  await tap(`.ep-card::${name}`, false);
  await sleep(300);
  await tap(".ep-settings .ep-back", false);
  await waitFor(".ep-top .ep-gear");
}
async function shot(name) {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(path.join(WORK, "edgestart-shots"), { recursive: true });
  fs.writeFileSync(path.join(WORK, "edgestart-shots", `${name}.png`), Buffer.from(data, "base64"));
  console.log("shot", name);
}

// Setup: no cursor, no PC music card, EdgePlay open, no game running.
await fetch(`${HUB}/m/edgeplay/demo/stop`);
await waitFor('.dock-btn[aria-label="Home"]');
await css("*{cursor:none!important}");
await sleep(1200);
await tap('.dock-btn[aria-label="EdgeStart"]', false);
await waitFor(".ep-top .ep-gear");
await sleep(2500);

if (mode === "shots") {
  for (const [file, view] of [["featured", "Featured"], ["grid", "Full grid"], ["shelf", "Shelf"], ["carousel", "Carousel"], ["list", "List"], ["cartridges", "Cartridges"]]) {
    await pickView(view);
    await settle(2200);
    await shot(file);
  }
  // Cartridges with one inserted
  await tap(".ep-rack-item@2", false);
  await settle(2500);
  await shot("cartridges-inserted");
  await pickView("Featured");
  await settle();
  await tap(".ep-ftile@0", false);
  await settle();
  await shot("sheet");
  await tap(".ep-sheet .ep-back", false);
  await tap(".ep-gear", false);
  await settle();
  await shot("settings");
  await tap(".ep-switch.keys", false);
  await settle(800);
  await tap(".ep-settings .ep-back", false);
  await settle();
  await shot("console-keys");
  await tap(".ep-gear", false);
  await tap(".ep-switch.keys", false);
  await sleep(500);
  await tap(".ep-settings .ep-back", false);
  // standing: the Xeneon turned upright
  await size(720, 2560);
  await pickView("Shelf");
  await settle(2500);
  await shot("standing");
  await size(2560, 720);
  await pickView("Featured");
} else {
  const dir = path.join(WORK, "frames-edgestart");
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
  const at = async (s) => { const wait = t0 + s * 1000 - Date.now(); if (wait > 0) await sleep(wait); };
  await at(1.8); await tap(".ep-sorts button::Playtime");
  await at(3.4); await tap(".ep-sorts button::Recent");
  await at(5.0); await tap(".ep-ftile@1");
  await at(7.0); await tap(".ep-switch.fav");
  await at(8.6); await tap(".ep-sheet .ep-back");
  await at(10.0); await tap(".ep-feat-play");
  await at(13.0); await tap('.dock-btn[aria-label="Home"]');
  await at(16.0); await tap(".hisl::Ember Tide");
  try { await at(18.0); await tap(".ep-gear"); } catch (e) { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(WORK, "edgestart-err.png"), Buffer.from(data, "base64")); console.log(await js(`[...document.querySelectorAll(".hisl, .ep-top *")].slice(0,30).map((e) => e.className + " | " + (e.innerText||"").slice(0,40)).join("\\n")`)); throw e; }
  await at(19.4); await tap(".ep-card::Carousel");
  await at(20.4); await tap(".ep-settings .ep-back");
  await at(21.8); await tap(".ep-arrow@1");
  await at(23.0); await tap(".ep-arrow@1");
  await at(24.6); await tap(".ep-gear");
  await at(25.8); await tap(".ep-card::Cartridges");
  await at(26.8); await tap(".ep-settings .ep-back");
  await at(28.4); await tap(".ep-rack-item@3");
  await at(32.5);
  await send("Page.stopScreencast");
  await sleep(300);
  frames.sort((a, b) => a.t - b.t);
  const end = frames[frames.length - 1].t + 0.5;
  const lines = ["ffconcat version 1.0"];
  frames.forEach((f, i) => lines.push(`file 'frames-edgestart/${f.file}'`, `duration ${((frames[i + 1]?.t ?? end) - f.t).toFixed(4)}`));
  lines.push(`file 'frames-edgestart/${frames[frames.length - 1].file}'`);
  fs.writeFileSync(path.join(WORK, "frames-edgestart.txt"), lines.join("\n"));
  console.log(`${frames.length} frames over ${(end - frames[0].t).toFixed(1)} s`);
}

ws.close();
edge.kill();
process.exit(0);
