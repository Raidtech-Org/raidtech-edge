// Bundles demo-hub.ts like modules/build.mjs bundles a module's hub (shared hub files map to the hub's globals).
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE0 = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE0, "..", "..", "..", ".demo", "wt"); // the clean worktree setup.ps1 makes
const HERE = path.dirname(fileURLToPath(import.meta.url));
const esbuild = createRequire(path.join(REPO, "apps", "hub", "package.json"))("esbuild");
const hubSrc = path.join(REPO, "apps", "hub", "src");
const norm = (p) => path.resolve(p).toLowerCase();
const SHARED = {
  [norm(path.join(hubSrc, "i18n.ts"))]: "module.exports = globalThis.RaidtechEdgeHub.i18n;",
  [norm(path.join(hubSrc, "module.ts"))]: "module.exports = globalThis.RaidtechEdgeHub.module;",
  [norm(path.join(hubSrc, "runtime.ts"))]: 'module.exports = { ...globalThis.RaidtechEdgeHub.runtime, resourcePath: (n) => require("node:path").join(__dirname, n) };',
};
await esbuild.build({
  entryPoints: [path.join(HERE, "demo-hub.ts")],
  outfile: process.argv[2],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  define: { DEMO_DIR: JSON.stringify(path.join(REPO, "..", "edgestart")) },
  logLevel: "warning",
  plugins: [{
    name: "shared",
    setup(b) {
      b.onResolve({ filter: /^\./ }, (a) => {
        const key = norm(path.resolve(a.resolveDir, a.path));
        return SHARED[key] ? { path: key, namespace: "hub-lib" } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: "hub-lib" }, (a) => ({ contents: SHARED[a.path], loader: "js" }));
    },
  }],
});
console.log("demo hub.js built");
