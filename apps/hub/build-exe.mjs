// Builds dist/RaidtechEdgeHub.exe: the hub as one Windows executable (Node single executable app).
//
//   pnpm hub:exe
//
// 1. builds the widget UI (apps/widget/dist/ui), embedded so the exe serves it to the XENEON EDGE
// 2. bundles the hub (src/exe.ts) into one CommonJS file with esbuild
// 3. node --build-sea: copies this node.exe and injects the bundle + assets (tray.ps1, front.ps1, media.ps1,
//    the XENEON EDGE window with its WebView2 DLLs, UI)
// 4. puts the Raidtech Edge logo (icon.ico) and version info in place of Node's
// 5. marks the exe as a GUI program, so it never opens a console window
import * as esbuild from "esbuild";
import * as ResEdit from "resedit";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const widget = path.resolve(root, "../widget");
const out = path.join(root, "dist");
const work = path.join(out, "sea");
const exe = path.join(out, "RaidtechEdgeHub.exe");

const [major] = process.versions.node.split(".").map(Number);
if (major < 25) throw new Error(`Node ${process.versions.node}: node --build-sea needs Node 25.5 or newer`);

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

console.log("· widget UI");
execFileSync(process.execPath, ["build.mjs"], { cwd: widget, stdio: "inherit" });

console.log("· bundle");
await esbuild.build({
  entryPoints: [path.join(root, "src", "exe.ts")],
  outfile: path.join(work, "hub.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  // ws's optional native speedups: required inside try/catch, absent is fine.
  external: ["bufferutil", "utf-8-validate"],
  define: { "import.meta.dirname": "__dirname" },
  legalComments: "none",
  logLevel: "warning",
});

// Assets embedded in the exe, extracted next to it at start (see src/runtime.ts).
const assets = {
  "tray.ps1": path.join(root, "src", "tray", "tray.ps1"),
  "logo.png": path.join(root, "src", "tray", "logo.png"),
  "front.ps1": path.join(root, "src", "modules", "launcher", "front.ps1"),
  "media.ps1": path.join(root, "src", "modules", "media", "media.ps1"),
};
// The window on the XENEON EDGE: helper script, its C# code and the WebView2 SDK files (DLLs + license).
const screenDir = path.join(root, "src", "screen");
for (const f of ["screen.ps1", "EdgeScreen.cs", "WindowPlacer.cs"]) assets[`screen/${f}`] = path.join(screenDir, f);
for (const f of fs.readdirSync(path.join(screenDir, "webview2")))
  assets[`screen/webview2/${f}`] = path.join(screenDir, "webview2", f);
const uiDir = path.join(widget, "dist", "ui");
for (const f of fs.readdirSync(uiDir)) if (!f.endsWith(".map")) assets[`ui/${f}`] = path.join(uiDir, f);

const version = /VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(root, "src", "version.ts"), "utf8"))[1];
const manifest = path.join(work, "manifest.json");
fs.writeFileSync(manifest, JSON.stringify({ version, files: Object.keys(assets) }));
assets["manifest.json"] = manifest;

const config = path.join(work, "sea.json");
fs.writeFileSync(
  config,
  JSON.stringify(
    {
      main: path.join(work, "hub.cjs"),
      output: exe,
      disableExperimentalSEAWarning: true,
      useCodeCache: false,
      useSnapshot: false,
      assets,
    },
    null,
    2,
  ),
);

console.log("· executable");
fs.rmSync(exe, { force: true });
execFileSync(process.execPath, ["--build-sea", config], { stdio: "inherit" });

// The Raidtech Edge logo and version info in place of Node's (Explorer, Task Manager, taskbar, Start menu, Apps list).
{
  const pe = ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(pe);
  const icons = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, "icon.ico"))).icons.map((i) => i.data);
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  if (groups.length === 0) throw new Error("no icon group in node.exe");
  for (const g of groups) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons);

  // Node's own strings go first, or the ones not replaced here would stay.
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (!info) throw new Error("no version info in node.exe");
  for (const lang of info.getAllLanguagesForStringValues()) info.removeAllStringValues(lang);
  const english = { lang: 1033, codepage: 1200 };
  info.setFileVersion(version, english.lang);
  info.setProductVersion(version, english.lang);
  info.setStringValues(english, {
    FileDescription: "Raidtech Edge Hub",
    ProductName: "Raidtech Edge Hub",
    CompanyName: "Raidtech",
    FileVersion: version,
    ProductVersion: version,
    InternalName: "RaidtechEdgeHub",
    OriginalFilename: "RaidtechEdgeHub.exe",
    LegalCopyright: "Raidtech Edge, MIT license. Includes Node.js, copyright Node.js contributors, MIT license.",
  });
  info.outputToResourceEntries(res.entries);

  res.outputResource(pe);
  fs.writeFileSync(exe, Buffer.from(pe.generate()));
}

// PE header: Subsystem 3 (console) -> 2 (Windows GUI). No console window, even on double-click.
const bin = fs.readFileSync(exe);
const pe = bin.readUInt32LE(0x3c);
if (bin.toString("latin1", pe, pe + 4) !== "PE\0\0") throw new Error("not a PE file");
bin.writeUInt16LE(2, pe + 0x5c);
fs.writeFileSync(exe, bin);

fs.rmSync(work, { recursive: true, force: true });
console.log(`✓ ${path.relative(process.cwd(), exe)} (v${version}, ${(bin.length / 1024 / 1024).toFixed(0)} Mo)`);
