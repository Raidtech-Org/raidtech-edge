// Minecraft: the official launcher (one tile) and the instances of Prism Launcher, PolyMC and ATLauncher (one tile
// each, started straight into that instance). Minecraft runs in Java: the running check matches the instance's
// folder in Java's command line (front.ps1), not the program's folder.
import fs from "node:fs";
import path from "node:path";
import { game, isDir, isFile, uninstall, winPath, type AppxGame, type Places } from "./launchers.ts";
import type { RegKey } from "./registry.ts";
import type { Game, Source } from "./types.ts";

/** The Microsoft Store's Minecraft Launcher package (xbox.ts lists it apart from the games). */
export const MINECRAFT_LAUNCHER_PFN = /^Microsoft\.4297127D64EC6_/i;

/** "key=value" lines of a Qt settings file (prismlauncher.cfg, instance.cfg); surrounding quotes removed. */
export function parseCfg(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([^=[\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2]!;
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    out[m[1]!] = v;
  }
  return out;
}

function read(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

const tileName = (instance: string) => `Minecraft · ${instance}`;

/** The official launcher: from Program Files, its uninstall entry, or the Microsoft Store. */
function official(reg: RegKey[], appx: AppxGame[], p: Required<Places>): Game[] {
  const dotMinecraft = path.win32.join(p.appData, ".minecraft");
  const entry = uninstall(reg).find((k) => /^Minecraft Launcher$/i.test(k.values.DisplayName ?? "") && k.values.InstallLocation);
  const exes = [
    entry ? path.win32.join(winPath(entry.values.InstallLocation!), "MinecraftLauncher.exe") : "",
    path.win32.join(p.programFilesX86, "Minecraft Launcher", "MinecraftLauncher.exe"),
    path.win32.join(p.programFiles, "Minecraft Launcher", "MinecraftLauncher.exe"),
  ];
  const exe = exes.find((e) => e && isFile(e));
  const store = appx.find((a) => MINECRAFT_LAUNCHER_PFN.test(a.pfn) && isDir(winPath(a.dir)));
  if (!exe && !store) return [];
  const exec = exe
    ? { file: exe, args: [], cwd: path.win32.dirname(exe) }
    : { file: path.win32.join(process.env.SystemRoot || "C:\\Windows", "explorer.exe"), args: [`shell:AppsFolder\\${store!.pfn}!${store!.app && /^[\w.-]+$/.test(store!.app) ? store!.app : "Minecraft"}`] };
  const dir = isDir(dotMinecraft) ? dotMinecraft : exe ? path.win32.dirname(exe) : winPath(store!.dir);
  return [game("minecraft", "java", "Minecraft", dir, { exec })];
}

/** Prism Launcher and PolyMC (MultiMC's descendants): same layout, instances started with --launch <folder>. */
function multiMcLike(source: Source, appName: string, exeName: string, cfgName: string, reg: RegKey[], p: Required<Places>): Game[] {
  const entry = uninstall(reg).find((k) => k.key.toLowerCase() === appName.toLowerCase() && k.values.InstallLocation);
  const installDir = entry ? winPath(entry.values.InstallLocation!) : path.win32.join(p.localAppData, "Programs", appName);
  const exe = path.win32.join(installDir, exeName);
  if (!isFile(exe)) return [];
  // Portable installs keep their data next to the program.
  const dataDir = isFile(path.win32.join(installDir, cfgName)) ? installDir : path.win32.join(p.appData, appName);
  const cfg = parseCfg(read(path.win32.join(dataDir, cfgName)) ?? "");
  const setting = cfg.InstanceDir || "instances";
  const instances = path.win32.isAbsolute(setting) ? winPath(setting) : path.win32.join(dataDir, setting);
  let folders: string[];
  try {
    folders = fs.readdirSync(instances).filter((f) => !/^[._]/.test(f));
  } catch {
    return [];
  }
  const out: Game[] = [];
  for (const folder of folders) {
    const dir = path.win32.join(instances, folder);
    const text = read(path.win32.join(dir, "instance.cfg"));
    if (text === undefined) continue;
    const inst = parseCfg(text);
    const g = game(source, folder, tileName(inst.name || folder), dir, { exec: { file: exe, args: ["--launch", folder], cwd: installDir } });
    const seconds = Number(inst.totalTimePlayed);
    if (Number.isFinite(seconds) && seconds > 0) g.playtimeMin = Math.round(seconds / 60);
    const last = Number(inst.lastLaunchTime);
    if (Number.isFinite(last) && last > 0) g.lastPlayed = last;
    out.push(g);
  }
  return out;
}

/** ATLauncher: instances\<folder>\instance.json, started with --launch <its name>. */
function atlauncher(p: Required<Places>): Game[] {
  const root = path.win32.join(p.appData, "ATLauncher");
  const exe = path.win32.join(root, "ATLauncher.exe");
  if (!isFile(exe)) return [];
  let folders: string[];
  try {
    folders = fs.readdirSync(path.win32.join(root, "instances"));
  } catch {
    return [];
  }
  const out: Game[] = [];
  for (const folder of folders) {
    const dir = path.win32.join(root, "instances", folder);
    let name = "";
    try {
      const json = JSON.parse(read(path.win32.join(dir, "instance.json")) ?? "") as { launcher?: { name?: unknown } };
      if (typeof json.launcher?.name === "string") name = json.launcher.name;
    } catch {
      continue; // not an instance
    }
    out.push(game("atlauncher", folder, tileName(name || folder), dir, { exec: { file: exe, args: ["--launch", name || folder], cwd: root } }));
  }
  return out;
}

export function readMinecraft(reg: RegKey[], appx: AppxGame[], places: Required<Places>): Game[] {
  return [
    ...official(reg, appx, places),
    ...multiMcLike("prism", "PrismLauncher", "prismlauncher.exe", "prismlauncher.cfg", reg, places),
    ...multiMcLike("polymc", "PolyMC", "polymc.exe", "polymc.cfg", reg, places),
    ...atlauncher(places),
  ];
}
