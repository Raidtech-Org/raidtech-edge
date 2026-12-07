// The contact sheet as a picture: dist/sheet.png, through headless Microsoft Edge (DevTools protocol, as tools/demos).
// Run after build.mjs (build.mjs --shot runs both). Serves dist itself on a spare port.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(root, "dist");
const PORT = 5191;
const DEBUG = 9335;
const WIDTH = 1600;
const SCALE = 1.5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const exe = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].map((p) => p && path.join(p, "Microsoft", "Edge", "Application", "msedge.exe")).find((p) => p && fs.existsSync(p));
if (!exe) throw new Error("Microsoft Edge not found: open dist/sheet.html in a browser instead");

const server = spawn(process.execPath, [path.join(root, "serve.mjs"), String(PORT)], { stdio: "ignore" });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "island-lab-"));
const edge = spawn(exe, ["--headless=new", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });

try {
  let targets = [];
  for (let i = 0; i < 50 && !targets.some((t) => t.type === "page"); i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${DEBUG}/json/list`)).json();
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      waiting.set(i, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

  await send("Page.enable");
  // Tall from the start: every screen is on screen, so none is throttled as a background frame.
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 9000, deviceScaleFactor: SCALE, mobile: false });
  await send("Page.navigate", { url: `http://localhost:${PORT}/sheet.html` });
  await sleep(1500);
  const total = await js("document.querySelectorAll('iframe').length");
  let ready = 0;
  for (let t = 0; t < 180 && ready < total; t++) {
    await sleep(1000);
    ready = await js("[...document.querySelectorAll('iframe')].filter((f) => f.contentWindow && f.contentWindow.__labReady).length");
  }
  console.log(`${ready} of ${total} screens ready`);
  // The crops follow the islands 1.5 to 6 s after each screen loads.
  await sleep(7000);
  // The sheet's own height (the page is as tall as the viewport set above, which may be taller).
  await js("document.body.classList.add('shot')");
  const height = await js("Math.ceil(document.querySelector('.sheet').getBoundingClientRect().bottom)");
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height, deviceScaleFactor: SCALE, mobile: false });
  await sleep(1500);
  const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 } });
  fs.writeFileSync(path.join(out, "sheet.png"), Buffer.from(data, "base64"));
  console.log(`contact sheet: ${path.join(out, "sheet.png")} (${WIDTH} × ${height} at ${SCALE}x)`);
  ws.close();
} finally {
  edge.kill();
  server.kill();
  await sleep(500);
  // Edge's helper processes can hold the profile a moment longer: retry, then leave it to the system's temp cleanup.
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    console.warn(`left behind (still in use): ${profile}`);
  }
}
process.exit(0);
