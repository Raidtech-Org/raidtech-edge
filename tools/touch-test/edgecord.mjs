// EdgeCord under a real finger: the built Edge, a made-up Discord and headless Edge driven with real touch input
// (Input.dispatchTouchEvent, not synthetic events). See README.md. Usage: node tools/touch-test/edgecord.mjs [folder for the shots]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SHOTS = process.argv[2];
const HUB_PORT = 47831;
const CDP_PORT = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- a hub home of its own, thrown away at the end ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "edgecord-touch-"));
const home = path.join(tmp, "home");
const mod = path.join(home, "modules", "discord");
fs.mkdirSync(mod, { recursive: true });
fs.cpSync(path.join(REPO, "modules", "dist", "discord"), mod, { recursive: true });
fs.copyFileSync(path.join(REPO, "tools", "demos", "fakes", "discord-hub.js"), path.join(mod, "hub.js"));
fs.writeFileSync(path.join(home, "modules", "package.json"), '{"type":"commonjs"}');
fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify({ edgeScreen: false, language: "en", dock: { order: ["discord"], hidden: [], slots: ["discord"] } })); // edgeScreen: no window on the real Xeneon

const hub = spawn(process.execPath, ["apps/hub/src/main.ts", "--no-tray"], {
  cwd: REPO,
  stdio: "ignore",
  env: { ...process.env, RAIDTECH_HUB_PORT: String(HUB_PORT), RAIDTECH_EDGE_HOME: home, RAIDTECH_ARC_PIPE: "\\\\.\\pipe\\arc-raiders-touch-test" },
});
const browser = spawn(
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ["--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${path.join(tmp, "profile")}`, "--window-size=2560,720", "--no-first-run", "--mute-audio", "--touch-events=enabled", "about:blank"],
  { stdio: "ignore" },
);

let failed = 0;
const report = (ok, name, detail = "") => {
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : detail);
};

try {
  let page;
  for (let i = 0; i < 75 && !page; i++) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === "page");
    } catch {}
    if (!page) await sleep(200);
  }
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${HUB_PORT}/m/ui/index.html`)).ok) break;
    } catch {}
    await sleep(250);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const waiting = new Map();
  const errors = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    // An error while drawing leaves the interface half drawn: always a failure.
    if (m.method === "Runtime.exceptionThrown") {
      const x = m.params.exceptionDetails;
      const text = (x.exception?.description ?? x.text).split("\n")[0];
      if (!errors.has(text)) report(false, "error in the page", (x.exception?.description ?? x.text).slice(0, 900));
      errors.add(text);
    }
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  const send = (method, params = {}) =>
    new Promise((ok, no) => {
      waiting.set(++seq, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const shot = async (name) => {
    if (!SHOTS) return;
    await sleep(500);
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  const demo = (name) => fetch(`http://localhost:${HUB_PORT}/m/discord/demo/${name}`);

  // --- input ---
  const input = {
    mouse: {
      down: (p) => send("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", buttons: 1, clickCount: 1 }),
      move: (p) => send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p, button: "left", buttons: 1 }),
      up: (p) => send("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "left", clickCount: 1 }),
    },
    touch: {
      down: (p) => send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }),
      move: (p) => send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [p] }),
      up: () => send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
    },
  };
  /** Center of the n-th element matching `css` whose text contains `text`; scrolled into view first. */
  const find = (css, { n = 0, text = "" } = {}) =>
    js(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(css)})].filter((e) => e.getBoundingClientRect().width && !e.closest("[inert], [aria-hidden=true]") && (e.innerText ?? "").includes(${JSON.stringify(text)}))[${n}];
      if (!el) return null;
      el.scrollIntoView({ block: "nearest" });
      const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
      const top = document.elementFromPoint(x, y);
      return { x, y, w: Math.round(b.width), h: Math.round(b.height), free: !!top && (el.contains(top) || top.contains(el)), top: top && top.outerHTML.slice(0, 160) };
    })()`);
  const until = async (expr, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await js(`!!(${expr})`)) return true;
    return false;
  };
  const press = async (kind, p, { hold = 70, slide = 0 } = {}) => {
    await input[kind].down({ x: p.x, y: p.y });
    await sleep(hold);
    const end = { x: p.x + slide, y: p.y };
    if (slide) {
      await input[kind].move(end);
      await sleep(50);
    }
    await input[kind].up(end);
  };
  /** Taps with a finger, then waits for what it must do. Also: nothing covers it, and it is big enough for a finger. */
  const tap = async (name, css, opts, expect) => {
    let p;
    for (let i = 0; i < 40 && !p; i++) {
      p = await find(css, opts);
      if (!p) await sleep(50);
    }
    if (!p) return report(false, name, "not on screen");
    await sleep(350); // its entrance is over
    p = await find(css, opts);
    if (!p.free) return report(false, name, `something covers it: ${p.top}`);
    if (Math.min(p.w, p.h) < 44) report(false, `${name}: size`, `${p.w} × ${p.h} px`);
    await js("window.seen = []");
    await press("touch", p);
    const done = await until(expect);
    if (!done) await shot(`failed-${name.replace(/\W+/g, "-")}`);
    report(done, name, `after the tap: not (${expect}); events: ${done ? "" : await js('window.seen.join(" ")')}`);
  };
  const Q = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const has = (s, text) => `[...document.querySelectorAll(${JSON.stringify(s)})].some((e) => e.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())}))`;
  const open = async () => {
    for (let i = 0; i < 60 && !(await js(`!!${Q('.dock-btn[aria-label="EdgeCord"]')}`)); i++) await sleep(150);
    await js(`${Q(".discord")} || ${Q('.dock-btn[aria-label="EdgeCord"]')}.click()`);
    await until(Q(".discord"));
    await until(Q(".dc-person-pic"));
    await sleep(900);
  };

  await send("Runtime.enable");
  await size(2560, 720);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Page.navigate", { url: `http://localhost:${HUB_PORT}/m/ui/index.html` });
  await open();

  const watchInput = () =>
    js(`window.seen = []; for (const t of ["pointerdown", "pointerup", "pointercancel", "click"]) addEventListener(t, (e) => seen.push(t + ">" + (e.target.className?.baseVal ?? e.target.className)), true)`);
  await watchInput();

  // --- the people in the call: tap, hold, slide, volume ---
  const muted = (i) => `/local-mute/.test(document.querySelectorAll(".dc-person")[${i}].className)`;
  for (const kind of ["mouse", "touch"]) {
    const on = async (i, opts) => {
      const p = await find(".dc-person-pic", { n: i });
      await press(kind, p, opts);
    };
    const panel = async (name, want, i, opts) => {
      await on(i, opts);
      await sleep(550); // a late click would close it
      const got = await js(`${Q(".dc-pop strong")}?.innerText ?? ${Q(".dc-sheet strong")}?.innerText ?? null`);
      report(got === want, `${kind}: ${name}`, `panel: ${got}`);
    };
    const close = async () => {
      await js(`${Q(".dc-pop-scrim")}?.click(); ${Q('.dc-sheet-head [aria-label="Close"]')}?.click()`);
      await sleep(200);
    };
    await panel("tap opens the person", "Milo", 1); await close();
    await panel("slow tap with a small move", "Milo", 1, { hold: 300, slide: 6 }); await close();
    await panel("hold opens nothing", null, 1, { hold: 750 });
    report(await js(muted(1)), `${kind}: hold mutes`);
    await on(1, { hold: 750 });
    report(await until(`!${muted(1)}`), `${kind}: hold again unmutes`);
    await panel("a slide does nothing", null, 2, { hold: 200, slide: 60 });
    await panel("tap on myself: settings", "Settings", 0); await close();
    await panel("tap opens another one", "Jules", 3);
    const s = await js(`(() => { const b = (${Q(".dc-pop [role=slider], .dc-pop input[type=range]")} ?? ${Q(".dc-pop [class*=slider]")}).getBoundingClientRect(); return { x: b.left + b.width * ${kind === "mouse" ? 0.25 : 0.75}, y: b.top + b.height / 2 }; })()`);
    await press(kind, s);
    report(await until(`document.querySelectorAll(".dc-person")[3].innerText.match(/\\d+/)?.[0] ${kind === "mouse" ? "< 60" : "> 140"}`), `${kind}: the volume follows`);
    await close();
  }
  await js(`document.querySelectorAll(".dc-person")[1].focus()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  report(await until(has(".dc-pop strong", "Milo")), "keyboard: Enter opens the person");

  // --- favorite friends ---
  await tap("star in a person's panel", ".dc-pop .dc-star", {}, Q('.dc-pop .dc-star[aria-pressed="true"]'));
  await shot("person");
  await js(`${Q(".dc-pop-scrim")}.click()`);
  await tap("Channels tab", ".dc-seg button", { n: 1 }, Q(".dc-channels"));
  await tap("favorites page", ".dc-server", {}, Q(".dc-friends-section"));
  report(await until(has(".dc-friend", "Chill lounge")), "a friend in voice is on a card, with where");
  report(await until(has(".dc-friend", "Milo")), "the one just starred is there too");
  await shot("friends");
  await tap("a channel's alert off", '.dc-bell[aria-pressed="true"]', {}, Q('.dc-bell[aria-pressed="false"]'));
  await tap("and on again", '.dc-bell[aria-pressed="false"]', {}, `!${Q('.dc-bell[aria-pressed="false"]')}`);
  await tap("Choose friends", ".dc-choose", {}, has(".dc-sheet h4", "People you know"));
  const stars = await js(`document.querySelectorAll(".dc-friend-row .dc-star.on").length`);
  await tap("add someone", ".dc-friend-row .dc-star:not(.on)", {}, `document.querySelectorAll(".dc-friend-row .dc-star.on").length === ${stars + 1}`);
  await tap("take them off", ".dc-friend-row .dc-star.on", { n: stars }, `document.querySelectorAll(".dc-friend-row .dc-star.on").length === ${stars}`);
  await shot("friends-sheet");
  await tap("search field", ".dc-search", {}, `document.activeElement?.className === "dc-search"`);
  await send("Input.insertText", { text: "sas" });
  report(await until(`${has(".dc-sheet h4", "Results")} && document.querySelectorAll(".dc-friend-row").length === 1`), "search by name");
  await tap("close the sheet", '.dc-sheet-head [aria-label="Close"]', {}, `!${Q(".dc-sheet")}`);

  // --- a friend comes to voice ---
  await demo("friend-noor");
  report(await until(has(".dc-popup", "Late night")), "voice alert in EdgeCord");
  report(await until(has(".dc-friend", "Noor")), "and on the friends' cards");
  await shot("alert");
  await tap("close the alert", '.dc-popup [aria-label="Close"]', {}, `!${Q(".dc-popup")}`);
  await demo("channel-open");
  await tap("Join on the alert", ".dc-popup .join", {}, `!${Q(".dc-popup")}`);
  await js(`${Q('.dock-btn[aria-label="Home"]')}.click()`);
  await sleep(700);
  await demo("friend-noor");
  report(await until(has("body", "Late night"), 4000), "voice alert in the island");
  await sleep(700);
  await shot("alert-island");
  await tap("Join in the island", '[aria-label="Join"]', {}, `!(${has("body", "Late night")})`);

  // --- direct messages: clearing ---
  await open();
  await demo("dm-lina");
  await demo("dm-lina");
  report(await until(`${Q(".dc-badge-count")}?.innerText === "2"`), "two messages on the bell");
  await js(`[...document.querySelectorAll(".dc-popup [aria-label=Close]")].forEach((b) => b.click())`);
  await tap("the bell", '.dc-head-btn[aria-label="Mentions and direct messages"]', {}, Q(".dc-inbox-group"));
  await shot("inbox");
  await tap("clear one conversation", '.dc-inbox-group [aria-label="Clear"]', {}, `!${Q(".dc-inbox-group")}`);
  await js(`${Q('.dc-sheet-head [aria-label="Close"]')}.click()`);
  await demo("dm-lina");
  await sleep(200);
  await js(`[...document.querySelectorAll(".dc-popup [aria-label=Close]")].forEach((b) => b.click())`);
  await tap("the bell again", '.dc-head-btn[aria-label="Mentions and direct messages"]', {}, Q(".dc-inbox-group"));
  await tap("Clear all", ".dc-sheet-head .dc-chip", {}, `!${Q(".dc-inbox-group")} && !${Q(".dc-badge-count")}`);
  await js(`${Q('.dc-sheet-head [aria-label="Close"]')}.click()`);
  await tap("Channels tab again", ".dc-seg button", { n: 1 }, Q(".dc-channels"));
  await demo("dm-lina");
  await js(`[...document.querySelectorAll(".dc-popup [aria-label=Close]")].forEach((b) => b.click())`);
  await tap("direct messages", '.dc-server[aria-label="Direct messages"]', {}, Q(".dc-dm.unread"));
  await shot("dms");
  await tap("Mark all as read", ".dc-channels-head .dc-chip", {}, `!${Q(".dc-dm.unread")} && !${Q(".dc-server-badge")}`);

  // --- hiding the chat ---
  await tap("Call tab", ".dc-seg button", {}, `${Q(".discord")}.dataset.tab === "call"`);
  await tap("hide the chat", '[aria-label="Hide the chat"]', {}, `!${Q(".dc-chatcard")} && ${Q('[aria-label="Show the chat"]')}`);
  await tap("read it in its tab", ".dc-seg button", { n: 2 }, `${Q(".discord")}.dataset.tab === "chat"`);
  await send("Page.reload");
  await sleep(1200);
  await open();
  await watchInput();
  report(await until(`!${Q(".dc-chatcard")} && ${Q('[aria-label="Show the chat"]')}`), "still hidden after a reload");
  await tap("show it again", '[aria-label="Show the chat"]', {}, Q(".dc-chatcard"));

  // --- other shapes: nothing wider than its card, the friends page readable ---
  await js(`document.querySelectorAll(".dc-seg button")[1].click()`);
  await until(Q(".dc-channels"));
  await js(`${Q(".dc-server")}.click()`);
  for (const [w, h] of [[720, 2560], [1280, 720], [840, 344], [2560, 720]]) {
    await size(w, h);
    await sleep(600);
    const over = await js(`[...document.querySelectorAll(".dc-friends-section, .dc-friend, .dc-vcard, .dc-channels-body, .dc-cat-row")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => { const r = e.getBoundingClientRect().right; return e.className + " (" + e.clientWidth + " px, too wide: " + [...e.querySelectorAll("*")].filter((c) => c.getBoundingClientRect().right > r).map((c) => c.className?.baseVal ?? c.className).slice(0, 4).join(" ") + ")"; }).join(", ")`);
    report(!over, `${w} × ${h}: nothing overflows`, over);
    await shot(`friends-${w}x${h}`);
  }
} catch (err) {
  failed++;
  console.log("FAIL", err.stack);
} finally {
  // Only what this script started.
  browser.kill();
  hub.kill();
  await sleep(700);
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    console.log(`left behind: ${tmp}`);
  }
}
console.log(failed ? `${failed} failed` : "all ok");
process.exit(failed ? 1 : 0);
