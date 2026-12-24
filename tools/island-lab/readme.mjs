// The README's pictures of the Edge Islands and their styles, drawn by the lab's screens (the real code, made-up
// content): docs/images/edge-islands.png and edge-island-styles.png. Run after build.mjs:
//   node tools/island-lab/build.mjs && node tools/island-lab/readme.mjs
// $env:LAB_PORT and $env:LAB_DEBUG_PORT when another session uses the ports.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");
const images = path.join(root, "..", "..", "docs", "images");
const PORT = Number(process.env.LAB_PORT ?? 5192);
const DEBUG = Number(process.env.LAB_DEBUG_PORT ?? 9336);
const WIDTH = 1280;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const none = { discord: { mode: "off" } };
const call = { discord: { mode: "call", people: 4, speaking: "one" } };
const game = { edgeplay: { mode: "game" } };
const raid = { arc: { mode: "raid" } };
const bar = { ...call, ...game, ...raid };

/** One screen (2560 x 720) scaled, showing `h` pixels of it from its top, `w` around the islands (centred right of the dock). */
const DOCK = 108;
const screen = (s, { scale, w = 2560, h = 720, strip = false }) =>
  `<div class="crop" style="width:${w * scale}px;height:${h * scale}px"><iframe src="screen.html${strip ? "?strip" : ""}#${encodeURIComponent(JSON.stringify(s))}" style="transform:scale(${scale});left:${-Math.min(2560 - w, (2560 - w + DOCK) / 2) * scale}px"></iframe></div>`;
const cell = (label, s, o) => `<figure>${screen(s, o)}<figcaption>${label}</figcaption></figure>`;

const alone = { scale: 0.7, w: 590, h: 116, strip: true };
const styled = { scale: 0.68, w: 920, h: 104, strip: true };
const pages = {
  "edge-islands": `<div class="wide">${screen(bar, { scale: 0.5 })}</div><div class="grid">${[
    cell("EdgeCord: an incoming call", { discord: { mode: "ring" } }, alone),
    cell("EdgeCord: a direct message", { discord: { mode: "message" } }, alone),
    cell("RaiderFlare: the raid", { ...none, ...raid }, alone),
    cell("RaiderFlare: a favorite condition is coming", { ...none, arc: { mode: "reminder" } }, alone),
    cell("EdgeStart: the game and its timer", { ...none, ...game }, alone),
    cell("DiverLink: a defense starts", { ...none, diver: { mode: "defense" } }, alone),
  ].join("")}</div>`,
  "edge-island-styles": `<div class="rows">${[
    ["Default", {}],
    ["Notch", { shape: "notch" }],
    ["Edge tint", { material: "edge-tint" }],
    ["Liquid glass", { material: "liquid-glass" }],
    ["Sound aura", { effect: "sound-aura" }],
    ["Notch + Liquid glass + Sound aura", { shape: "notch", material: "liquid-glass", effect: "sound-aura" }],
  ].map(([label, skins]) => cell(label, { ...bar, skins }, styled)).join("")}</div>`,
};
const html = (body) => `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;background:#0b0d12;color:#e8ecf4;font:500 15px "Segoe UI",sans-serif}
.crop{position:relative;overflow:hidden}iframe{position:absolute;top:0;width:2560px;height:720px;border:0;transform-origin:0 0}
.wide{border-bottom:1px solid #1d2230}
.grid,.rows{display:grid;gap:14px 12px;padding:18px 10px 20px}.grid{grid-template-columns:repeat(3,1fr)}.rows{grid-template-columns:1fr 1fr;justify-items:center}
.grid figure{justify-self:center}figure{margin:0}figcaption{text-align:center;color:#b6c0d4}
.rows figcaption{color:#e8ecf4}
</style>${body}`;

const exe = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].map((p) => p && path.join(p, "Microsoft", "Edge", "Application", "msedge.exe")).find((p) => p && fs.existsSync(p));
if (!exe) throw new Error("Microsoft Edge not found");
if (!fs.existsSync(path.join(dist, "screen.html"))) throw new Error("run build.mjs first");
const server = spawn(process.execPath, [path.join(root, "serve.mjs"), String(PORT)], { stdio: "ignore" });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "island-lab-"));
const edge = spawn(exe, ["--headless=new", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });

try {
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${DEBUG}/json/list`)).json()).find((t) => t.type === "page");
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      waiting.set(++id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  await send("Page.enable");
  for (const [name, body] of Object.entries(pages)) {
    const file = `readme-${name}.html`;
    fs.writeFileSync(path.join(dist, file), html(body));
    await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 1400, deviceScaleFactor: 1.5, mobile: false });
    await send("Page.navigate", { url: `http://localhost:${PORT}/${file}` });
    await sleep(1000);
    const ready = "[...document.querySelectorAll('iframe')].every((f) => f.contentWindow?.__labReady)";
    for (let t = 0; t < 40 && !(await js(ready)); t++) await sleep(500);
    if (!(await js(ready))) throw new Error(`${name}: a screen never got ready`);
    await sleep(7000); // the islands settle (entry, slim views)
    const height = await js("Math.ceil(document.body.getBoundingClientRect().height)");
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 } });
    fs.writeFileSync(path.join(images, `${name}.png`), Buffer.from(data, "base64"));
    console.log(`${name}.png: ${WIDTH} x ${height} at 1.5x`);
  }
  ws.close();
} finally {
  edge.kill();
  server.kill();
  await sleep(500);
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    console.warn(`left behind (still in use): ${profile}`);
  }
}
process.exit(0);
