// Builds two things:
//   dist/widget  the iCUE widget = a tiny loader (packaged once into a .icuewidget)
//   dist/ui      the real UI bundle (app.js/app.css), served to the loader by Raidtech Edge Hub,
//                + index.html, the page the hub shows on the XENEON EDGE in its own window (no iCUE)
//
//   node build.mjs        production build
//   node build.mjs --dev  watch dist/ui (the hub reloads the XENEON EDGE on every change)
//                         + preview page at http://localhost:5173/widget/preview.html
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");
const widgetOut = path.join(dist, "widget");
const uiOut = path.join(dist, "ui");
const dev = process.argv.includes("--dev");

// dist/ui is overwritten in place (not deleted) so the running hub keeps serving it during rebuilds.
fs.rmSync(widgetOut, { recursive: true, force: true });
fs.cpSync(path.join(root, "static"), widgetOut, { recursive: true });
// The page shown by the hub's own window on the XENEON EDGE (no iCUE), next to the bundle it loads.
fs.mkdirSync(uiOut, { recursive: true });
fs.copyFileSync(path.join(root, "screen", "index.html"), path.join(uiOut, "index.html"));
if (dev) fs.copyFileSync(path.join(root, "dev", "preview.html"), path.join(widgetOut, "preview.html"));

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: { app: path.join(root, "src", "main.tsx") },
  outdir: uiOut,
  bundle: true,
  // Loaded through a classic <script> tag by the loader.
  format: "iife",
  // iCUE widget runtime is QtWebEngine 6.9 (Chromium 130).
  target: "chrome130",
  jsx: "automatic",
  jsxImportSource: "preact",
  minify: !dev,
  sourcemap: dev ? "inline" : false,
  legalComments: "none",
  logLevel: "info",
  define: { __DEV__: String(dev) },
};

if (dev) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: dist, port: Number(process.env.PORT) || 5173, host: "localhost" });
  console.log(`\n  Preview: http://localhost:${port}/widget/preview.html  (needs "pnpm hub" running)\n`);
} else {
  await esbuild.build(options);
}
