// The launchers other than Steam and Epic: Battle.net, Riot Client, Ubisoft Connect, GOG, Rockstar Games, EA app and
// Xbox. Each one leaves its installs in the registry (its own key or Windows' uninstall list), Xbox in its Store
// packages (xbox.ts); a game counts only when
// its folder is still there (uninstalling often leaves the key behind). Read only: nothing is ever written.
import fs from "node:fs";
import path from "node:path";
import { MINECRAFT_LAUNCHER_PFN, readMinecraft } from "./minecraft.ts";
import { UNINSTALL_ROOTS, type RegKey } from "./registry.ts";
import type { Exec, Game, Source } from "./types.ts";

export function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Windows path, backslashes, no trailing slash ("Z:/Jeux/Foo/" → "Z:\Jeux\Foo"): the running check compares these. */
export function winPath(p: string): string {
  const n = path.win32.normalize(p.trim().replace(/^"|"$/g, ""));
  return n.length > 3 ? n.replace(/[\\/]+$/, "") : n;
}

/** First quoted (or space-free) program of a command line: `"C:\a b\x.exe" --y` → `C:\a b\x.exe`. */
export function commandFile(cmd: string): string {
  const m = /^\s*"([^"]+)"|^\s*(\S+)/.exec(cmd);
  return m ? (m[1] ?? m[2] ?? "") : "";
}

/** Splits arguments the simple Windows way: spaces, with "quoted parts" kept whole. */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/"([^"]*)"|(\S+)/g)) out.push(m[1] ?? m[2]!);
  return out;
}

function sizeOf(values: Record<string, string>): number {
  const kb = Number(values.EstimatedSize);
  return Number.isFinite(kb) && kb > 0 ? kb * 1024 : 0;
}

export function game(source: Source, id: string, name: string, installDir: string, how: { launch?: string; exec?: Exec }, size = 0): Game {
  return { id: `${source}:${id}`, source, name, sizeOnDisk: size, updatePending: false, installDir, art: {}, ...how };
}

export const uninstall = (reg: RegKey[]) => reg.filter((k) => UNINSTALL_ROOTS.includes(k.root));
const under = (reg: RegKey[], suffix: string) => reg.filter((k) => k.root.endsWith(suffix));

/** Battle.net's install ids (`--uid=` of its uninstaller) → the product code its game launchers take. */
const BLIZZARD_CODES: Record<string, string> = {
  prometheus: "pro",
  wow: "wow",
  fenris: "fen",
  hs_beta: "wtcg",
  s1: "s1",
  s2: "s2",
  diablo3: "d3",
  heroes: "hero",
  osi: "osi",
  w3: "w3",
  viper: "vipr",
  odin: "odin",
  lazarus: "lazr",
  zeus: "zeus",
  fore: "fore",
  auks: "auks",
  rtro: "rtro",
  wlby: "wlby",
  anbs: "anbs",
  gryphon: "gry",
};

/**
 * Battle.net: its uninstall entries (publisher Blizzard, `--uid=<id>`). Started like its own shortcut does: the
 * "<Game> Launcher.exe" in the game's folder with `--productcode=`, else the Battle.net app opens on it.
 */
export function readBattleNet(reg: RegKey[]): Game[] {
  const entries = uninstall(reg).filter((k) => /blizzard/i.test(k.values.Publisher ?? ""));
  const uidOf = (k: RegKey) => /--uid=("?)([^"\s]+)\1/.exec(k.values.UninstallString ?? "")?.[2];
  const app = entries.find((k) => uidOf(k) === "battle.net");
  const appExe = app?.values.InstallLocation ? path.win32.join(winPath(app.values.InstallLocation), "Battle.net.exe") : undefined;
  const out: Game[] = [];
  for (const k of entries) {
    const uid = uidOf(k);
    const dir = k.values.InstallLocation ? winPath(k.values.InstallLocation) : "";
    if (!uid || uid === "battle.net" || !dir || !isDir(dir)) continue;
    const code = BLIZZARD_CODES[uid];
    let launcher: string | undefined;
    try {
      launcher = fs.readdirSync(dir).find((f) => / Launcher\.exe$/i.test(f));
    } catch {
      // Unreadable folder: the Battle.net app below.
    }
    let exec: Exec | undefined;
    if (launcher) exec = { file: path.win32.join(dir, launcher), args: code ? [`--productcode=${code}`] : [], cwd: dir };
    else if (appExe && isFile(appExe)) exec = { file: appExe, args: code ? [`--exec=launch ${code.toUpperCase()}`] : [] };
    if (!exec) continue;
    out.push(game("battlenet", uid, k.values.DisplayName || path.win32.basename(dir), dir, { exec }, sizeOf(k.values)));
  }
  return out;
}

/** Riot Client: its uninstall entries "Riot Game <product>.<patchline>", started like its shortcut does. */
export function readRiot(reg: RegKey[]): Game[] {
  const out: Game[] = [];
  for (const k of uninstall(reg)) {
    const m = /^Riot Game (.+)\.([^.]*)$/.exec(k.key);
    if (!m || /^riot[_ ]client$/i.test(m[1]!)) continue;
    const [, product, patchline] = m as unknown as [string, string, string];
    const client = commandFile(k.values.UninstallString ?? "");
    const dir = k.values.InstallLocation ? winPath(k.values.InstallLocation) : "";
    if (!dir || !isDir(dir) || !/RiotClientServices\.exe$/i.test(client) || !isFile(client)) continue;
    const args = [`--launch-product=${product}`];
    if (patchline) args.push(`--launch-patchline=${patchline}`);
    out.push(game("riot", `${product}.${patchline}`, k.values.DisplayName || product, dir, { exec: { file: winPath(client), args } }, sizeOf(k.values)));
  }
  return out;
}

/** Ubisoft Connect: Launcher\Installs\<id>; the name from its uninstall entry "Uplay Install <id>". */
export function readUbisoft(reg: RegKey[]): Game[] {
  const names = new Map(uninstall(reg).flatMap((k) => (/^Uplay Install (\d+)$/.exec(k.key) ? [[k.key.slice(14), k] as const] : [])));
  const out: Game[] = [];
  for (const k of under(reg, "\\Ubisoft\\Launcher\\Installs")) {
    if (!/^\d+$/.test(k.key) || !k.values.InstallDir) continue;
    const dir = winPath(k.values.InstallDir);
    if (!isDir(dir)) continue;
    const u = names.get(k.key)?.values;
    out.push(game("ubisoft", k.key, u?.DisplayName || path.win32.basename(dir), dir, { launch: `uplay://launch/${k.key}/0` }, u ? sizeOf(u) : 0));
  }
  return out;
}

/** GOG: GOG.com\Games\<id>. Its games run without the launcher: the hub starts the game's own program. */
export function readGog(reg: RegKey[]): Game[] {
  const out: Game[] = [];
  for (const k of under(reg, "\\GOG.com\\Games")) {
    const v = k.values;
    if (v.dependsOn || !v.gameName || !v.path || !v.exe) continue; // a DLC, or half written
    const dir = winPath(v.path);
    const exe = winPath(v.exe);
    if (!isDir(dir) || !isFile(exe)) continue;
    const cwd = v.workingDir ? winPath(v.workingDir) : path.win32.dirname(exe);
    out.push(game("gog", k.key, v.gameName, dir, { exec: { file: exe, args: splitArgs(v.launchParam ?? ""), cwd } }));
  }
  return out;
}

/** Rockstar Games: its own key per title, started through the Rockstar Games Launcher (it signs in first). */
export function readRockstar(reg: RegKey[]): Game[] {
  const keys = under(reg, "\\Rockstar Games");
  const rgl = keys.find((k) => k.key === "Launcher")?.values.InstallFolder;
  const launcher = rgl ? path.win32.join(winPath(rgl), "Launcher.exe") : undefined;
  const out: Game[] = [];
  for (const k of keys) {
    if (k.key === "Launcher" || /social club/i.test(k.key) || !k.values.InstallFolder) continue;
    const dir = winPath(k.values.InstallFolder);
    if (!isDir(dir)) continue;
    let exec: Exec | undefined;
    if (launcher && isFile(launcher)) exec = { file: launcher, args: ["-launchTitleInFolder", dir] };
    else {
      // No launcher found: the title's own Play*.exe, which opens it.
      let play: string | undefined;
      try {
        play = fs.readdirSync(dir).find((f) => /^Play.*\.exe$/i.test(f));
      } catch {
        // Unreadable folder: no way to start it.
      }
      if (play) exec = { file: path.win32.join(dir, play), args: [], cwd: dir };
    }
    if (!exec) continue;
    const id = k.key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    out.push(game("rockstar", id, path.win32.basename(dir), dir, { exec }));
  }
  return out;
}

const unxml = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * An EA game's __Installer\installerdata.xml: its content ids and the programs its launchers run (trial ones left
 * out), relative to the install folder. A path starts with the registry value it is under, "[HKEY_...\Install Dir]".
 */
export function parseInstallerData(xml: string): { contentIds: string[]; exes: string[] } {
  const contentIds = [...xml.matchAll(/<contentID>\s*([^<\s]+)\s*<\/contentID>/gi)].map((m) => unxml(m[1]!));
  const exes: string[] = [];
  for (const m of xml.matchAll(/<launcher\b[^>]*>([\s\S]*?)<\/launcher>/gi)) {
    const block = m[1]!;
    if (/<trial>\s*(1|true)\s*<\/trial>/i.test(block)) continue;
    const file = /<filePath>\s*([^<]+?)\s*<\/filePath>/i.exec(block)?.[1];
    if (!file) continue;
    const rel = unxml(file).replace(/^\[[^\]]*\]/, "").replace(/^[\\/]+/, "");
    if (/\.exe$/i.test(rel) && !path.win32.isAbsolute(rel) && !rel.split(/[\\/]/).includes("..")) exes.push(rel);
  }
  return { contentIds, exes };
}

/**
 * EA app (and Origin): its games' uninstall entries run EAInstaller's Cleanup.exe. Started by the game's own
 * program, which hands over to the EA app (it signs in first); else through the EA app's origin2:// link.
 */
export function readEa(reg: RegKey[]): Game[] {
  const out: Game[] = [];
  for (const k of uninstall(reg)) {
    if (!/EAInstaller\\.*Cleanup\.exe/i.test(k.values.UninstallString ?? "")) continue;
    const dir = k.values.InstallLocation ? winPath(k.values.InstallLocation) : "";
    if (!dir || !isDir(dir)) continue;
    let data = { contentIds: [] as string[], exes: [] as string[] };
    try {
      data = parseInstallerData(fs.readFileSync(path.join(dir, "__Installer", "installerdata.xml"), "utf8"));
    } catch {
      // No installer data: no way to start it, skipped below.
    }
    const exe = data.exes.map((e) => path.win32.join(dir, e)).find(isFile);
    let how: { launch?: string; exec?: Exec };
    if (exe) how = { exec: { file: exe, args: [], cwd: path.win32.dirname(exe) } };
    else if (data.contentIds.length) how = { launch: `origin2://game/launch?offerIds=${data.contentIds.map(encodeURIComponent).join(",")}&autoDownload=1` };
    else continue;
    const id = data.contentIds[0] ?? k.key.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    out.push(game("ea", id, k.values.DisplayName || path.win32.basename(dir), dir, how, sizeOf(k.values)));
  }
  return out;
}

/** What xbox.ts's PowerShell gives for each Store package that is a game (it has a MicrosoftGame.config). */
export interface AppxGame {
  pfn: string; // package family name
  dir: string; // install folder, e.g. C:\XboxGames\Forza Horizon 5\Content
  app?: string | null; // the application id of its manifest
  name?: string | null; // MicrosoftGame.config's DefaultDisplayName (may be an ms-resource: reference)
  pkg?: string | null; // package name
}

/** Xbox app / Microsoft Store games, started through their app id like the Start menu does. */
export function readXbox(list: AppxGame[], windir = process.env.SystemRoot || "C:\\Windows"): Game[] {
  const out: Game[] = [];
  const explorer = path.win32.join(windir, "explorer.exe");
  for (const a of list) {
    if (!a.pfn || !/^[\w.-]+_[a-z0-9]+$/i.test(a.pfn) || !a.dir || MINECRAFT_LAUNCHER_PFN.test(a.pfn)) continue;
    const dir = winPath(a.dir);
    if (!isDir(dir)) continue;
    const app = a.app && /^[\w.-]+$/.test(a.app) ? a.app : "Game";
    // "C:\XboxGames\Forza Horizon 5\Content" is named after its parent folder when the config gives no plain name.
    const folder = /\\content$/i.test(dir) ? path.win32.basename(path.win32.dirname(dir)) : "";
    const name = a.name && !/^ms-resource:/i.test(a.name) ? a.name : folder || a.pkg || a.pfn;
    out.push(game("xbox", a.pfn, name, dir, { exec: { file: explorer, args: [`shell:AppsFolder\\${a.pfn}!${app}`] } }));
  }
  return out;
}

/** Amazon Games: its uninstall entries run "Amazon Game Remover.exe ... -p <product id>"; amazon-games://play/<id>. */
export function readAmazon(reg: RegKey[]): Game[] {
  const out: Game[] = [];
  for (const k of uninstall(reg)) {
    const cmd = k.values.UninstallString ?? "";
    if (!/Amazon Game Remover\.exe/i.test(cmd)) continue;
    const id = /\s-p\s+"?([\w.-]+)"?/.exec(cmd)?.[1];
    const dir = k.values.InstallLocation ? winPath(k.values.InstallLocation) : "";
    if (!id || !dir || !isDir(dir)) continue;
    out.push(game("amazon", id, k.values.DisplayName || path.win32.basename(dir), dir, { launch: `amazon-games://play/${encodeURIComponent(id)}` }, sizeOf(k.values)));
  }
  return out;
}

/** HoYoPlay's games, by their code (hk4e_global → Genshin), with the program each one runs. */
const HOYO: { re: RegExp; name: string; exes: string[] }[] = [
  { re: /^hk4e/, name: "Genshin Impact", exes: ["GenshinImpact.exe", "YuanShen.exe"] },
  { re: /^hkrpg/, name: "Honkai: Star Rail", exes: ["StarRail.exe"] },
  { re: /^nap/, name: "Zenless Zone Zero", exes: ["ZenlessZoneZero.exe"] },
  { re: /^bh3/, name: "Honkai Impact 3rd", exes: ["BH3.exe"] },
];

/**
 * HoYoPlay: HKCU\Software\Cognosphere\HYP\<version>\<game code> (miHoYo\HYP in China), value GameInstallPath.
 * The games run on their own (no sign-in in the launcher), so the hub starts the game's program.
 */
export function readHoyo(reg: RegKey[]): Game[] {
  const out: Game[] = [];
  for (const k of reg.filter((r) => /\\HYP$/i.test(r.root))) {
    const code = k.key.split("\\").pop() ?? "";
    const known = HOYO.find((h) => h.re.test(code));
    const where = k.values.GameInstallPath;
    if (!known || !where) continue;
    const dir = winPath(where);
    const exe = known.exes.map((e) => path.win32.join(dir, e)).find(isFile);
    if (!exe) continue;
    out.push(game("hoyoplay", code, known.name, dir, { exec: { file: exe, args: [], cwd: dir } }));
  }
  return out;
}

/** Bloxstrap and its forks: they start Roblox the way they are set up (their mods, their FPS unlock). */
const BLOXSTRAPS = ["Bloxstrap", "Fishstrap", "Voidstrap", "Lunastrap"];

/**
 * Roblox: one tile that opens the Roblox app (the experiences are picked there). Through Bloxstrap (or a fork) when
 * it handles Roblox, else the official player in %LOCALAPPDATA%\Roblox\Versions.
 */
export function readRoblox(reg: RegKey[], localAppData = process.env.LOCALAPPDATA ?? ""): Game[] {
  for (const k of uninstall(reg)) {
    const fork = BLOXSTRAPS.find((b) => k.key.toLowerCase() === b.toLowerCase());
    const dir = k.values.InstallLocation ? winPath(k.values.InstallLocation) : "";
    if (!fork || !dir) continue;
    const exe = path.win32.join(dir, `${fork}.exe`);
    if (isFile(exe)) return [game("roblox", "player", "Roblox", dir, { exec: { file: exe, args: ["-player"], cwd: dir } })];
  }
  const official = uninstall(reg).find((k) => k.key === "roblox-player")?.values.InstallLocation;
  const dirs = official ? [winPath(official)] : [];
  // The player updates into a new version-<hash> folder: the newest one that has it.
  if (localAppData) {
    const versions = path.win32.join(localAppData, "Roblox", "Versions");
    try {
      const found = fs
        .readdirSync(versions)
        .map((v) => path.win32.join(versions, v))
        .filter((d) => isFile(path.win32.join(d, "RobloxPlayerBeta.exe")))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      dirs.push(...found);
    } catch {
      // No Roblox folder.
    }
  }
  const dir = dirs.find((d) => isFile(path.win32.join(d, "RobloxPlayerBeta.exe")));
  return dir ? [game("roblox", "player", "Roblox", dir, { exec: { file: path.win32.join(dir, "RobloxPlayerBeta.exe"), args: [], cwd: dir } })] : [];
}

const SC_CHANNELS: Record<string, string> = { LIVE: "Star Citizen", PTU: "Star Citizen PTU", EPTU: "Star Citizen EPTU", "TECH-PREVIEW": "Star Citizen Tech Preview", HOTFIX: "Star Citizen Hotfix" };

/** The StarCitizen folders the RSI Launcher's logs mention ("...\StarCitizen\LIVE"), newest last. */
export function starCitizenRoots(log: string): string[] {
  const out: string[] = [];
  for (const m of log.matchAll(/([A-Za-z]:(?:\\\\|\\|\/)[^"\n]*?StarCitizen)(?:\\\\|\\|\/)(?:LIVE|PTU|EPTU|TECH-PREVIEW|HOTFIX)\b/g)) {
    const root = winPath(m[1]!.replace(/\\\\/g, "\\"));
    const i = out.findIndex((r) => r.toLowerCase() === root.toLowerCase());
    if (i >= 0) out.splice(i, 1);
    out.push(root);
  }
  return out;
}

/**
 * Star Citizen through the RSI Launcher. Its settings are encrypted, so the game's folder comes from the launcher's
 * logs (and the default folder); one tile per channel installed (LIVE, PTU...). Play opens the launcher: the game
 * only starts from there, signed in.
 */
export function readRsi(reg: RegKey[], appData = process.env.APPDATA ?? "", programFiles = process.env.ProgramFiles ?? "C:\\Program Files"): Game[] {
  const entry = uninstall(reg).find((k) => /Uninstall RSI Launcher\.exe/i.test(k.values.UninstallString ?? ""));
  const launcherDir = entry ? path.win32.dirname(commandFile(entry.values.UninstallString!)) : path.win32.join(programFiles, "Roberts Space Industries", "RSI Launcher");
  const launcher = path.win32.join(launcherDir, "RSI Launcher.exe");
  if (!isFile(launcher)) return [];
  const roots = [path.win32.join(programFiles, "Roberts Space Industries", "StarCitizen")];
  const logs = path.join(appData, "rsilauncher", "logs");
  try {
    for (const f of fs.readdirSync(logs).filter((f) => /\.log$/i.test(f)).sort()) {
      roots.push(...starCitizenRoots(fs.readFileSync(path.join(logs, f), "utf8")));
    }
  } catch {
    // No logs: the default folder only.
  }
  const out: Game[] = [];
  const seen = new Set<string>();
  for (const root of roots.reverse()) {
    for (const [channel, name] of Object.entries(SC_CHANNELS)) {
      const dir = path.win32.join(root, channel);
      if (seen.has(channel) || !isFile(path.win32.join(dir, "Bin64", "StarCitizen.exe"))) continue;
      seen.add(channel); // the folder the logs mention last wins
      out.push(game("rsi", channel.toLowerCase(), name, dir, { exec: { file: launcher, args: [], cwd: launcherDir } }));
    }
  }
  return out;
}

/** Where some launchers keep their data, for the readers that look outside the registry. */
export interface Places {
  appData?: string;
  localAppData?: string;
  programFiles?: string;
  programFilesX86?: string;
}

/** Every game of the other launchers. A game Steam or Epic already lists (same folder) is left to them. */
export function readLaunchers(reg: RegKey[], known: Game[] = [], appx: AppxGame[] = [], places: Places = {}): Game[] {
  const taken = known.map((g) => winPath(g.installDir).toLowerCase() + "\\");
  const inKnown = (dir: string) => {
    const d = dir.toLowerCase() + "\\";
    return taken.some((t) => d.startsWith(t) || t.startsWith(d));
  };
  const seen = new Set<string>();
  const out: Game[] = [];
  const p = {
    appData: places.appData ?? process.env.APPDATA ?? "",
    localAppData: places.localAppData ?? process.env.LOCALAPPDATA ?? "",
    programFiles: places.programFiles ?? process.env.ProgramFiles ?? "C:\\Program Files",
    programFilesX86: places.programFilesX86 ?? process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
  };
  const readers: (() => Game[])[] = [readBattleNet, readRiot, readUbisoft, readGog, readRockstar, readEa, readAmazon, readHoyo].map((r) => () => r(reg));
  readers.push(
    () => readXbox(appx),
    () => readRsi(reg, p.appData, p.programFiles),
    () => readRoblox(reg, p.localAppData),
    () => readMinecraft(reg, appx, p),
  );
  for (const read of readers) {
    let found: Game[];
    try {
      found = read();
    } catch {
      continue; // one launcher's odd data never hides the others
    }
    for (const g of found) {
      if (seen.has(g.id) || inKnown(g.installDir)) continue;
      seen.add(g.id);
      out.push(g);
    }
  }
  return out;
}
