// Builds installable modules: modules/<id>/module.json -> modules/dist/<id>/ (manifest.json + files).
//
//   pnpm modules:build                 every module
//   pnpm modules:build discord         one module
//   pnpm modules:build discord --install   then copies it to %APPDATA%\RaidtechEdge\modules\<id>
//                                          (RAIDTECH_EDGE_HOME if set); a running hub loads it by itself
//
// module.json is the manifest (see ModuleManifest in packages/protocol) plus a "build" section:
//   "build": { "hub": "hub.ts", "view": "view.ts", "files": { "<name in the package>": "<source file or folder>" } }
//
// Shared files are never copied into a module: imports of the interface's hub.ts, hooks.ts, i18n.ts, icons.tsx,
// shell/nav.ts, shell/Slider.tsx and Preact become window.RaidtechEdge.libs; imports of the hub's i18n.ts,
// module.ts and runtime.ts become globalThis.RaidtechEdgeHub. Any other file of the interface or the hub outside
// the module's own folder is refused: it would be a second copy with its own state.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(root, "..");
const esbuild = createRequire(path.join(repo, "apps", "hub", "package.json"))("esbuild");
const widgetSrc = path.join(repo, "apps", "widget", "src");
const hubSrc = path.join(repo, "apps", "hub", "src");

const args = process.argv.slice(2);
const install = args.includes("--install");
const wanted = args.filter((a) => !a.startsWith("--"));

const norm = (p) => path.resolve(p).toLowerCase();
const inside = (file, dir) => norm(file).startsWith(norm(dir) + path.sep);

const VIEW_SHARED = {
  [norm(path.join(widgetSrc, "addons.ts"))]: "addons",
  [norm(path.join(widgetSrc, "hub.ts"))]: "hub",
  [norm(path.join(widgetSrc, "hooks.ts"))]: "hooks",
  [norm(path.join(widgetSrc, "i18n.ts"))]: "i18n",
  [norm(path.join(widgetSrc, "icons.tsx"))]: "icons",
  [norm(path.join(widgetSrc, "shell", "nav.ts"))]: "nav",
  [norm(path.join(widgetSrc, "shell", "Slider.tsx"))]: "slider",
};
const VIEW_BARE = new Set(["preact", "preact/hooks", "preact/jsx-runtime"]);

const HUB_SHARED = {
  [norm(path.join(hubSrc, "i18n.ts"))]: "module.exports = globalThis.RaidtechEdgeHub.i18n;",
  [norm(path.join(hubSrc, "module.ts"))]: "module.exports = globalThis.RaidtechEdgeHub.module;",
  // Files the module ships (keys.ps1…) sit next to its hub.js.
  [norm(path.join(hubSrc, "runtime.ts"))]:
    'module.exports = { ...globalThis.RaidtechEdgeHub.runtime, resourcePath: (name) => require("node:path").join(__dirname, name) };',
};

/** Maps shared imports onto the globals; refuses private files of the app outside the module's folders. */
function sharedPlugin(kind, ownDirs) {
  return {
    name: "raidtech-shared",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (a) => {
        if (kind === "view" && VIEW_BARE.has(a.path)) return { path: a.path, namespace: "edge-lib" };
        if (!a.path.startsWith(".")) return undefined;
        const file = path.resolve(a.resolveDir, a.path);
        const key = norm(file);
        if (kind === "view" && VIEW_SHARED[key]) return { path: VIEW_SHARED[key], namespace: "edge-lib" };
        if (kind === "hub" && HUB_SHARED[key]) return { path: key, namespace: "hub-lib" };
        const app = kind === "view" ? widgetSrc : hubSrc;
        if (inside(file, app) && !ownDirs.some((d) => inside(file, d)) && !/\.css$/.test(file))
          return { errors: [{ text: `${path.relative(repo, file)} is not shared with modules (see modules/build.mjs)` }] };
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: "edge-lib" }, (a) => ({
        contents: `module.exports = window.RaidtechEdge.libs[${JSON.stringify(a.path)}];`,
        loader: "js",
      }));
      build.onLoad({ filter: /.*/, namespace: "hub-lib" }, (a) => ({ contents: HUB_SHARED[a.path], loader: "js" }));
    },
  };
}

/** Folders whose files belong to the module (imports from there are bundled): the entry's imports' folders. */
function ownDirsOf(id) {
  return [path.join(widgetSrc, "modules", id), path.join(hubSrc, "modules", id), path.join(root, id)];
}

function dataDir() {
  if (process.env.RAIDTECH_EDGE_HOME) return process.env.RAIDTECH_EDGE_HOME;
  return path.join(process.env.APPDATA ?? path.join(os.homedir(), ".config"), "RaidtechEdge");
}

async function buildOne(id) {
  const src = path.join(root, id);
  const def = JSON.parse(fs.readFileSync(path.join(src, "module.json"), "utf8"));
  if (def.id !== id) throw new Error(`${id}/module.json: id is "${def.id}"`);
  const { build = {}, ...manifest } = def;
  const out = path.join(root, "dist", id);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const own = ownDirsOf(id);

  if (build.view) {
    await esbuild.build({
      entryPoints: { view: path.join(src, build.view) },
      outdir: out,
      bundle: true,
      format: "iife",
      target: "chrome130",
      jsx: "automatic",
      jsxImportSource: "preact",
      minify: true,
      legalComments: "none",
      logLevel: "warning",
      define: { __DEV__: "false" },
      plugins: [sharedPlugin("view", own)],
    });
    if (!fs.existsSync(path.join(out, "view.css"))) delete manifest.style;
  }
  if (build.hub) {
    await esbuild.build({
      entryPoints: [path.join(src, build.hub)],
      outfile: path.join(out, "hub.js"),
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node24",
      legalComments: "none",
      logLevel: "warning",
      plugins: [sharedPlugin("hub", own)],
    });
  }
  for (const [name, from] of Object.entries(build.files ?? {})) {
    const target = path.join(out, name);
    const source = path.resolve(src, from);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // A folder ("art": "art") comes whole, with its sub-folders.
    if (fs.statSync(source).isDirectory()) fs.cpSync(source, target, { recursive: true });
    else fs.copyFileSync(source, target);
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const size = fs.readdirSync(out, { recursive: true }).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
  console.log(`✓ ${id} v${manifest.version} → ${path.relative(process.cwd(), out)} (${Math.round(size / 1024)} Ko)`);

  if (install) {
    const target = path.join(dataDir(), "modules", id);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(out, target, { recursive: true });
    console.log(`  installed in ${target}`);
  }
}

const all = fs.readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(root, e.name, "module.json")))
  .map((e) => e.name);
const ids = wanted.length ? wanted : all;
for (const id of ids) {
  if (!all.includes(id)) throw new Error(`no module "${id}" (modules: ${all.join(", ")})`);
  await buildOne(id);
}
