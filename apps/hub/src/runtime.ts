/**
 * Where the hub finds its own files, whether it runs from the repo (node src/main.ts)
 * or as the single executable (RaidtechEdgeHub.exe, Node SEA).
 *
 * In the executable, helper scripts and the widget UI are embedded as SEA assets and
 * extracted next to the exe (<exe dir>\resources) on start.
 */
import fs from "node:fs";
import path from "node:path";
import sea from "node:sea";

export const isExe = (): boolean => {
  try {
    return sea.isSea();
  } catch {
    return false;
  }
};

/** Folder of the running exe (only meaningful in the executable). */
export const exeDir = () => path.dirname(process.execPath);

/** Where the executable extracts its embedded files. */
export const resourcesDir = () => path.join(exeDir(), "resources");

/** Repo locations (dev). `import.meta.dirname` is this file's folder: apps/hub/src. */
const DEV_FILES: Record<string, string> = {
  "tray.ps1": "tray/tray.ps1",
  "keys.ps1": "modules/discord/keys.ps1",
  "front.ps1": "modules/launcher/front.ps1",
  "media.ps1": "modules/media/media.ps1",
};

/** A helper script shipped with the hub (tray.ps1, keys.ps1, screen/screen.ps1: paths under src/ in dev). */
export function resourcePath(name: keyof typeof DEV_FILES | string): string {
  if (isExe()) return path.join(resourcesDir(), name);
  return path.join(import.meta.dirname, DEV_FILES[name] ?? name);
}

/** The widget UI bundle served to the XENEON EDGE. */
export function uiDir(): string {
  if (process.env.RAIDTECH_UI_DIR) return process.env.RAIDTECH_UI_DIR;
  if (isExe()) return path.join(resourcesDir(), "ui");
  return path.resolve(import.meta.dirname, "../../widget/dist/ui");
}

export interface AssetManifest {
  version: string;
  files: string[];
}

/**
 * Writes the embedded files to <exe dir>\resources when missing or different.
 * Returns the number of files written. No-op outside the executable.
 */
export function extractResources(): number {
  if (!isExe()) return 0;
  const manifest = JSON.parse(sea.getAsset("manifest.json", "utf8")) as AssetManifest;
  let written = 0;
  for (const name of manifest.files) {
    const data = Buffer.from(sea.getAsset(name));
    const file = path.join(resourcesDir(), ...name.split("/"));
    let same = false;
    try {
      same = fs.readFileSync(file).equals(data);
    } catch {
      /* missing */
    }
    if (same) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    written++;
  }
  return written;
}
