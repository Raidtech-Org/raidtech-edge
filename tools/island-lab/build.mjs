// Builds the Edge Island lab into tools/island-lab/dist:
//   index.html   the interactive lab (lab.tsx): every input of the islands as a control, the real screen beside
//   sheet.html   the contact sheet (sheet.tsx): every case of scenario.ts side by side
//   screen.html  the real interface and Edges (screen.tsx) on a made-up hub (fakeHub.ts), at the Xeneon's size
// plus the styles' CSS, the Edges' icons, RaiderFlare's condition art and made-up pictures (avatars, a game).
//
//   node tools/island-lab/build.mjs           build
//   node tools/island-lab/build.mjs --shot    build, then sheet.png (headless Microsoft Edge) of the contact sheet
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(root, "..", "..");
const widget = path.join(repo, "apps", "widget");
const esbuild = createRequire(path.join(widget, "package.json"))("esbuild");
const out = path.join(root, "dist");
const realHub = path.join(widget, "src", "hub.ts").toLowerCase();

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

/** The hub client becomes the lab's (every importer: the shell, the islands, the Edges). */
const fakeHubPlugin = {
  name: "lab-hub",
  setup(build) {
    build.onResolve({ filter: /hub\.ts$/ }, (a) => {
      const file = path.resolve(a.resolveDir, a.path);
      return file.toLowerCase() === realHub ? { path: path.join(root, "fakeHub.ts") } : undefined;
    });
  },
};

/** The repository's island styles (cosmetics/<id>/manifest.json): a new style joins the controls and the cases by itself. */
const STYLES = fs
  .readdirSync(path.join(repo, "cosmetics"))
  .map((id) => JSON.parse(fs.readFileSync(path.join(repo, "cosmetics", id, "manifest.json"), "utf8")))
  .filter((m) => m.kind === "cosmetic" && m.target === "island")
  .map((m) => ({ id: m.id, name: m.name.en ?? m.id, slot: m.slot, conflicts: m.conflicts ?? [], version: m.version }));

const common = {
  bundle: true,
  format: "iife",
  target: "chrome130",
  jsx: "automatic",
  jsxImportSource: "preact",
  nodePaths: [path.join(widget, "node_modules")],
  loader: { ".png": "file", ".jpg": "file", ".svg": "file", ".woff2": "file" },
  define: { __DEV__: "false", __LAB_STYLES__: JSON.stringify(STYLES) },
  legalComments: "none",
  logLevel: "warning",
  minify: true,
  outdir: out,
};
await esbuild.build({ ...common, entryPoints: { screen: path.join(root, "screen.tsx") }, plugins: [fakeHubPlugin] });
await esbuild.build({ ...common, entryPoints: { lab: path.join(root, "lab.tsx"), sheet: path.join(root, "sheet.tsx") } });

const SEARCH =
  "A test bench for the Edge Islands of Raidtech Edge, the pill bar at the top of the Xeneon Edge touchscreen. It runs the real interface with made-up calls, messages, raids and games, with a control for every state, setting and style, and a contact sheet of every combination side by side.";
const page = (title, script, css) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<meta name="claude:search" content="${SEARCH}" />
<link rel="stylesheet" href="${css}" />
</head>
<body>
<div id="lab"></div>
<script src="${script}"></script>
</body>
</html>
`;
fs.writeFileSync(path.join(out, "index.html"), page("Edge Island lab", "lab.js", "lab.css"));
fs.writeFileSync(path.join(out, "sheet.html"), page("Edge Island contact sheet", "sheet.js", "sheet.css"));
// The screen: the interface's page (apps/widget/screen/index.html) at the Xeneon's size, pop-up timers held.
fs.writeFileSync(
  path.join(out, "screen.html"),
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Raidtech Edge (lab)</title>
<script>
  // Each screen keeps its own storage (the view shown, the language, streamer mode): the contact sheet runs many side
  // by side on one origin.
  (function () {
    var data = {};
    var store = {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function (k, v) { data[k] = String(v); },
      removeItem: function (k) { delete data[k]; },
      clear: function () { data = {}; },
      key: function (i) { return Object.keys(data)[i] || null; },
      get length() { return Object.keys(data).length; },
    };
    Object.defineProperty(window, "localStorage", { value: store, configurable: true });
  })();
  // "Pop-ups stay": the 6 s of a pop-up, the 5 s of a capture, the 10 s of a voice alert and the 3.5 s of a join / leave do not run out.
  (function () {
    var set = window.setTimeout;
    window.setTimeout = function (fn, ms) {
      if (window.__labHold && (ms === 6000 || ms === 5000 || ms === 3500 || ms === 10000)) return 0;
      return set.apply(window, arguments);
    };
  })();
</script>
<link rel="stylesheet" href="screen.css" />
<style>
  html, body { margin: 0; overflow: hidden; background: #0b0d12; }
  html, body, #app { width: var(--lab-w, 2560px) !important; height: var(--lab-h, 720px) !important; }
</style>
</head>
<body>
<div id="app"></div>
<script src="screen.js"></script>
</body>
</html>
`,
);

// ---------- files the screen loads ----------

const copy = (from, to) => fs.cpSync(from, path.join(out, to), { recursive: true });
for (const { id } of STYLES) {
  copy(path.join(repo, "cosmetics", id, "skin.css"), `cosmetics/${id}/skin.css`);
  copy(path.join(repo, "cosmetics", id, "icon.svg"), `cosmetics/${id}/icon.svg`);
}
for (const id of ["discord", "arc-raiders", "flaresync", "edgeplay", "helldivers", "jellyfin", "captuwured"]) copy(path.join(repo, "modules", id, "icon.svg"), `lab/m/${id}/icon.svg`);
// RaiderFlare's own pictures (shipped with the Edge): the conditions' and the maps' art.
for (const dir of ["cond", "map"]) copy(path.join(repo, "modules", "arc-raiders", "art", dir), `m/arc-raiders/art/${dir}`);

// Made-up pictures: faces, a game that does not exist, a condition icon.
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.writeFileSync(path.join(out, file), text);
};
const FACES = {
  alex: ["#2f6f8f", "#a5d8ef"],
  maya: ["#8f3f5f", "#f2b8cf"],
  jules: ["#a1542a", "#f6c49e"],
  theo: ["#2e7d5b", "#a9e3c8"],
  sam: ["#5b4a9e", "#cfc3f7"],
  lou: ["#7a6a2a", "#ece0a0"],
  noe: ["#365a8c", "#b5cdf0"],
  zoe: ["#8a3a3a", "#f0b3b3"],
  ines: ["#2a6b70", "#9ee0e4"],
  noa: ["#6b3d8a", "#dcbcf2"],
  maximilienneaurore: ["#4b5d2a", "#d0e3a6"],
};
for (const [name, [bg, fg]] of Object.entries(FACES))
  write(
    `lab/av/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/><circle cx="32" cy="26" r="12" fill="${fg}"/><path d="M10 64c2-14 11-21 22-21s20 7 22 21z" fill="${fg}"/></svg>`,
  );
const SCENE = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2b4f"/><stop offset=".55" stop-color="#c8643b"/><stop offset=".7" stop-color="#f0a05a"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#sky)"/>
<circle cx="${w * 0.68}" cy="${h * 0.62}" r="${h * 0.09}" fill="#ffd9a0"/>
<rect y="${h * 0.68}" width="${w}" height="${h * 0.32}" fill="#0e2433"/>
<path d="M0 ${h * 0.68} L${w * 0.32} ${h * 0.56} L${w * 0.42} ${h * 0.68}z" fill="#13202a"/>
<rect x="${w * 0.24}" y="${h * 0.3}" width="${w * 0.04}" height="${h * 0.3}" fill="#e9e2d6"/>
<rect x="${w * 0.235}" y="${h * 0.26}" width="${w * 0.05}" height="${h * 0.05}" fill="#2b2b2b"/>
<path d="M${w * 0.26} ${h * 0.285} L${w * 0.9} ${h * 0.12} L${w * 0.9} ${h * 0.3}z" fill="#fff3c4" opacity=".25"/>
</svg>`;
write("lab/cover.svg", SCENE(600, 900));
write("lab/hero.svg", SCENE(1920, 620));
write("lab/cond-icon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#3a2a14"/><path d="M32 12l6 14 15 1-12 9 4 15-13-8-13 8 4-15-12-9 15-1z" fill="#f2b33d"/></svg>`);

console.log(`island lab built: ${path.relative(repo, out)}`);

// ---------- the contact sheet as a picture ----------

if (process.argv.includes("--shot")) execFileSync(process.execPath, [path.join(root, "shot.mjs")], { stdio: "inherit" });
