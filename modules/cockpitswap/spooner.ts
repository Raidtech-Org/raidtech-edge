// Finding Spooner Systems on the PC, reading how its window is set, telling whether it runs. Pure where it can be:
// the file system and the process list come in as functions so the tests can fake them.
//
// Spooner Systems is a fan-made Star Citizen dashboard by CitizenSpooner (https://systems.citizenspooner.com). It is
// not part of this Edge: we only start the copy the user installed and step our window aside for it. Nothing of it is
// copied, changed or served.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WindowMode } from "./types.ts";

export const EXE = "SpoonerSystems.exe";
/** Its official page (the only download, which its licence asks to point to). */
export const SITE = "https://systems.citizenspooner.com";

/** Where its app folder is: the folder that holds bin\SpoonerSystems.exe. */
export function appRoot(exe: string): string {
  return path.dirname(path.dirname(exe));
}

/** True for a path to an exe named SpoonerSystems.exe that exists. */
export function isSpoonerExe(p: unknown, exists: (p: string) => boolean = fs.existsSync): p is string {
  return typeof p === "string" && path.isAbsolute(p) && path.basename(p).toLowerCase() === EXE.toLowerCase() && exists(p);
}

/** Folders its zip is usually unpacked in (its README says Documents\Spooner Systems), from the user's home. */
export function searchRoots(home = os.homedir()): string[] {
  return ["Documents", "Downloads", "Desktop", path.join("OneDrive", "Documents"), path.join("OneDrive", "Desktop")]
    .map((d) => path.join(home, d))
    .concat([home, "C:\\Games", "D:\\Games"]);
}

export interface Fs {
  exists(p: string): boolean;
  /** Sub-folder names of `dir` ([] when it cannot be read). */
  dirs(dir: string): string[];
}

export const realFs: Fs = {
  exists: fs.existsSync,
  dirs(dir) {
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      return [];
    }
  },
};

/**
 * Looks for <root>\<folder>\bin\SpoonerSystems.exe, one or two folders down (the GitHub zip unpacks into
 * "SpoonerSystems-Beta-<sha>", sometimes inside a folder of the same name). Newest-looking match first is not
 * needed: the first one found wins, and the user can pick another.
 */
export function findSpooner(roots: string[], f: Fs = realFs): string | undefined {
  const hit = (dir: string) => {
    const exe = path.join(dir, "bin", EXE);
    return f.exists(exe) ? exe : undefined;
  };
  for (const root of roots) {
    for (const a of f.dirs(root)) {
      if (/^(\.|\$|node_modules$|AppData$)/i.test(a)) continue;
      const one = path.join(root, a);
      const found = hit(one) ?? (/spooner/i.test(a) ? f.dirs(one).map((b) => hit(path.join(one, b))).find(Boolean) : undefined);
      if (found) return found;
    }
  }
  return undefined;
}

/** Its window setting (data\window.json "mode"): "edge" fills the Xeneon, "window" floats, "auto" picks. */
export function readWindowMode(exe: string, read: (p: string) => string = (p) => fs.readFileSync(p, "utf8")): WindowMode | undefined {
  try {
    const mode = JSON.parse(read(path.join(appRoot(exe), "data", "window.json")))?.mode;
    return mode === "edge" || mode === "window" || mode === "auto" ? mode : undefined;
  } catch {
    return undefined;
  }
}

/** True when `tasklist /FO CSV /NH` output lists SpoonerSystems.exe. */
export function listsSpooner(tasklistCsv: string): boolean {
  return tasklistCsv.split(/\r?\n/).some((l) => l.toLowerCase().startsWith(`"${EXE.toLowerCase()}"`));
}
