// Builds the iCUE widget into dist/widget (the folder `icuewidget package` turns into a .icuewidget).
//   node build.mjs        production build
//   node build.mjs --dev  watch + local server with a XENEON EDGE size preview at http://localhost:5173/preview.html
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(root, "dist", "widget");
const dev = process.argv.includes("--dev");

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, "static"), out, { recursive: true });
if (dev) fs.copyFileSync(path.join(root, "dev", "preview.html"), path.join(out, "preview.html"));

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: { "scripts/app": path.join(root, "src", "main.tsx") },
  outdir: out,
  bundle: true,
  // iCUE loads <script src> as a classic script and validates it with vm.Script: no ES modules.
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
  const { port } = await ctx.serve({ servedir: out, port: 5173, host: "localhost" });
  console.log(`\n  Preview: http://localhost:${port}/preview.html\n`);
} else {
  await esbuild.build(options);
}
