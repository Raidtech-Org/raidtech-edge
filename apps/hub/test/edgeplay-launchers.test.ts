import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import {
  commandFile,
  parseInstallerData,
  readBattleNet,
  readEa,
  readGog,
  readLaunchers,
  readRiot,
  readRockstar,
  readUbisoft,
  readXbox,
  readAmazon,
  readHoyo,
  readRoblox,
  readRsi,
  splitArgs,
  starCitizenRoots,
  winPath,
} from "../../../modules/edgeplay/launchers.ts";
import { parseCfg, readMinecraft } from "../../../modules/edgeplay/minecraft.ts";
import { parseAppxJson } from "../../../modules/edgeplay/xbox.ts";
import { parseRegJson, type RegKey } from "../../../modules/edgeplay/registry.ts";
import { addStoreArt, KNOWN_ART, normalizeName, pickApp } from "../../../modules/edgeplay/storeart.ts";
import type { Game } from "../../../modules/edgeplay/types.ts";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "edgeplay-launchers-"));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

function dir(...parts: string[]): string {
  const d = path.join(ROOT, ...parts);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function file(...parts: string[]): string {
  const f = path.join(ROOT, ...parts);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "");
  return f;
}

const UN = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const UN_CU = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const key = (root: string, k: string, values: Record<string, string>): RegKey => ({ root, key: k, values });

test("winPath, commandFile and splitArgs", () => {
  assert.equal(winPath("Z:/Jeux/Valorant/Riot Games/VALORANT/live/"), "Z:\\Jeux\\Valorant\\Riot Games\\VALORANT\\live");
  assert.equal(winPath("C:\\"), "C:\\");
  assert.equal(commandFile('"C:\\a b\\x.exe" --y=1'), "C:\\a b\\x.exe");
  assert.equal(commandFile("C:\\x.exe --y"), "C:\\x.exe");
  assert.deepEqual(splitArgs('-a "b c" d'), ["-a", "b c", "d"]);
  assert.deepEqual(splitArgs(""), []);
});

test("parseRegJson keeps well-formed keys only, a single object too", () => {
  assert.deepEqual(parseRegJson('{"root":"R","key":"K","values":{"A":"x","N":3,"Z":null}}'), [{ root: "R", key: "K", values: { A: "x", N: "3" } }]);
  assert.deepEqual(parseRegJson('[{"root":"R"},null,"x"]'), []);
  assert.deepEqual(parseRegJson("not json"), []);
  assert.deepEqual(parseRegJson(""), []);
});

test("Battle.net: games from Blizzard uninstall entries, started by their own launcher with the product code", () => {
  const ow = dir("bnet", "Overwatch");
  file("bnet", "Overwatch", "Overwatch Launcher.exe");
  const d4 = dir("bnet", "Diablo IV"); // no launcher in its folder: the Battle.net app opens it
  const app = dir("bnet", "Battle.net");
  file("bnet", "Battle.net", "Battle.net.exe");
  const unin = (uid: string) => `"C:\\ProgramData\\Battle.net\\Agent\\Blizzard Uninstaller.exe" --lang=frFR --uid=${uid} --displayname="x"`;
  const reg = [
    key(UN, "Battle.net", { Publisher: "Blizzard Entertainment", InstallLocation: app, UninstallString: unin("battle.net") }),
    key(UN, "Overwatch", { Publisher: "Blizzard Entertainment", DisplayName: "Overwatch", InstallLocation: ow, UninstallString: unin("prometheus"), EstimatedSize: "2" }),
    key(UN, "Diablo IV", { Publisher: "Blizzard Entertainment", DisplayName: "Diablo IV", InstallLocation: d4, UninstallString: unin("fenris") }),
    key(UN, "Gone", { Publisher: "Blizzard Entertainment", DisplayName: "Gone", InstallLocation: path.join(ROOT, "nope"), UninstallString: unin("wow") }),
    key(UN, "Other", { Publisher: "Someone", DisplayName: "Other", InstallLocation: ow, UninstallString: unin("x") }),
  ];
  const games = readBattleNet(reg);
  assert.deepEqual(
    games.map((g) => [g.id, g.name, g.exec?.file, g.exec?.args, g.sizeOnDisk]),
    [
      ["battlenet:prometheus", "Overwatch", path.join(ow, "Overwatch Launcher.exe"), ["--productcode=pro"], 2048],
      ["battlenet:fenris", "Diablo IV", path.join(app, "Battle.net.exe"), ["--exec=launch FEN"], 0],
    ],
  );
});

test("Riot: its uninstall entries, started through RiotClientServices; the client itself is not a game", () => {
  const client = file("riot", "Riot Client", "RiotClientServices.exe");
  const val = dir("riot", "VALORANT", "live");
  const svc = (p: string, l: string) => `"${client}" --uninstall-product=${p} --uninstall-patchline=${l}`;
  const reg = [
    key(UN_CU, "Riot Game Riot_Client.", { DisplayName: "Riot Client", InstallLocation: path.dirname(client), UninstallString: svc("Riot_Client", "") }),
    key(UN_CU, "Riot Game valorant.live", { DisplayName: "VALORANT", InstallLocation: val.replace(/\\/g, "/") + "/", UninstallString: svc("valorant", "live") }),
    key(UN_CU, "Riot Game league_of_legends.live", { DisplayName: "League of Legends", InstallLocation: path.join(ROOT, "nope"), UninstallString: svc("league_of_legends", "live") }),
  ];
  const games = readRiot(reg);
  assert.equal(games.length, 1);
  assert.equal(games[0]!.id, "riot:valorant.live");
  assert.equal(games[0]!.installDir, val);
  assert.deepEqual(games[0]!.exec, { file: client, args: ["--launch-product=valorant", "--launch-patchline=live"] });
});

test("Ubisoft: Installs keys with their name from the uninstall list, a uplay:// launch", () => {
  const ac = dir("ubi", "Assassin's Creed Mirage");
  const reg = [
    key("HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs", "13504", { InstallDir: ac.replace(/\\/g, "/") + "/" }),
    key("HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs", "11903", { InstallDir: path.join(ROOT, "uninstalled") }),
    key(UN, "Uplay Install 13504", { DisplayName: "Assassin's Creed Mirage", Publisher: "Ubisoft" }),
  ];
  assert.deepEqual(
    readUbisoft(reg).map((g) => [g.id, g.name, g.installDir, g.launch]),
    [["ubisoft:13504", "Assassin's Creed Mirage", ac, "uplay://launch/13504/0"]],
  );
});

test("GOG: games run from their own program; DLCs and missing programs are skipped", () => {
  const w3 = dir("gog", "The Witcher 3");
  const exe = file("gog", "The Witcher 3", "bin", "x64", "witcher3.exe");
  const root = "HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games";
  const reg = [
    key(root, "1207664663", { gameName: "The Witcher 3: Wild Hunt", path: w3, exe, workingDir: path.dirname(exe), launchParam: '-net "a b"' }),
    key(root, "1", { gameName: "DLC", path: w3, exe, dependsOn: "1207664663" }),
    key(root, "2", { gameName: "Broken", path: w3, exe: path.join(w3, "missing.exe") }),
  ];
  const games = readGog(reg);
  assert.equal(games.length, 1);
  assert.equal(games[0]!.id, "gog:1207664663");
  assert.deepEqual(games[0]!.exec, { file: exe, args: ["-net", "a b"], cwd: path.dirname(exe) });
});

test("Rockstar: titles through the Rockstar Games Launcher, named after their folder", () => {
  const rgl = dir("rockstar", "Launcher");
  file("rockstar", "Launcher", "Launcher.exe");
  const gta = dir("rockstar", "Grand Theft Auto V Enhanced");
  const root = "HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games";
  const reg = [
    key(root, "Launcher", { InstallFolder: rgl }),
    key(root, "Rockstar Games Social Club", { InstallFolder: rgl }),
    key(root, "GTAV Enhanced", { InstallFolder: gta }),
    key(root, "Red Dead Redemption 2", { InstallFolder: path.join(ROOT, "gone") }),
  ];
  assert.deepEqual(
    readRockstar(reg).map((g) => [g.id, g.name, g.exec]),
    [["rockstar:gtav-enhanced", "Grand Theft Auto V Enhanced", { file: path.join(rgl, "Launcher.exe"), args: ["-launchTitleInFolder", gta] }]],
  );
});

test("readLaunchers leaves a game Steam already lists (same folder) to Steam", () => {
  const gta = dir("dedupe", "steamapps", "common", "Grand Theft Auto V Enhanced");
  const rgl = dir("dedupe", "Launcher");
  file("dedupe", "Launcher", "Launcher.exe");
  const root = "HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games";
  const reg = [key(root, "Launcher", { InstallFolder: rgl }), key(root, "GTAV Enhanced", { InstallFolder: gta })];
  const steam = { id: "steam:3240220", source: "steam", installDir: gta } as Game;
  const none = path.join(ROOT, "none");
  const places = { appData: none, localAppData: none, programFiles: none, programFilesX86: none };
  assert.equal(readLaunchers(reg, [], [], places).length, 1);
  assert.equal(readLaunchers(reg, [steam], [], places).length, 0);
});

const INSTALLER_DATA = `<?xml version="1.0" encoding="UTF-8"?>
<DiPManifest version="4.0">
  <contentIDs><contentID>196216</contentID><contentID>1035052</contentID></contentIDs>
  <runtime>
    <launcher><filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Battlefield 2042\\Install Dir]BF2042_Trial.exe</filePath><trial>1</trial></launcher>
    <launcher><filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Battlefield 2042\\Install Dir]BF2042.exe</filePath><trial>0</trial></launcher>
    <launcher><filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Battlefield 2042\\Install Dir]..\\evil.exe</filePath></launcher>
  </runtime>
</DiPManifest>`;

test("EA installerdata.xml: content ids and non-trial programs inside the folder", () => {
  assert.deepEqual(parseInstallerData(INSTALLER_DATA), { contentIds: ["196216", "1035052"], exes: ["BF2042.exe"] });
  assert.deepEqual(parseInstallerData("garbage"), { contentIds: [], exes: [] });
});

test("EA app: games whose uninstaller is EAInstaller's Cleanup.exe; its program, else the origin2:// link", () => {
  const bf = dir("ea", "Battlefield 2042");
  file("ea", "Battlefield 2042", "BF2042.exe");
  fs.mkdirSync(path.join(bf, "__Installer"), { recursive: true });
  fs.writeFileSync(path.join(bf, "__Installer", "installerdata.xml"), INSTALLER_DATA);
  const fifa = dir("ea", "FC 25"); // installer data but its program is missing
  fs.mkdirSync(path.join(fifa, "__Installer"), { recursive: true });
  fs.writeFileSync(path.join(fifa, "__Installer", "installerdata.xml"), "<contentIDs><contentID>Origin.OFR.50.0005</contentID></contentIDs>");
  const cleanup = (g: string) => `"C:\\Program Files\\Common Files\\EAInstaller\\${g}\\Cleanup.exe" uninstall_game -autologging`;
  const reg = [
    key(UN, "{BF}", { DisplayName: "Battlefield™ 2042", InstallLocation: bf, UninstallString: cleanup("Battlefield 2042"), Publisher: "Electronic Arts" }),
    key(UN, "{FC}", { DisplayName: "EA SPORTS FC™ 25", InstallLocation: fifa, UninstallString: cleanup("FC 25") }),
    key(UN, "{NOPE}", { DisplayName: "Gone", InstallLocation: path.join(ROOT, "gone"), UninstallString: cleanup("Gone") }),
    key(UN, "Steam App 1", { DisplayName: "Not EA", InstallLocation: bf, UninstallString: "steam://uninstall/1" }),
  ];
  assert.deepEqual(
    readEa(reg).map((g) => [g.id, g.name, g.exec ?? g.launch]),
    [
      ["ea:196216", "Battlefield™ 2042", { file: path.join(bf, "BF2042.exe"), args: [], cwd: bf }],
      ["ea:Origin.OFR.50.0005", "EA SPORTS FC™ 25", "origin2://game/launch?offerIds=Origin.OFR.50.0005&autoDownload=1"],
    ],
  );
});

test("Xbox: Store games started through their app id; plain names, else the XboxGames folder's", () => {
  const fh5 = dir("xbox", "Forza Horizon 5", "Content");
  const sea = dir("xbox", "Sea of Thieves", "Content");
  const list = [
    { pfn: "Microsoft.624F8B84B80_8wekyb3d8bbwe", dir: fh5, app: "Microsoft.SunriseBaseGame", name: "Forza Horizon 5", pkg: "Microsoft.624F8B84B80" },
    { pfn: "Microsoft.SeaofThieves_8wekyb3d8bbwe", dir: sea, app: null, name: "ms-resource:GameDisplayName", pkg: "Microsoft.SeaofThieves" },
    { pfn: "Gone_8wekyb3d8bbwe", dir: path.join(ROOT, "gone"), app: "Game", name: "Gone" },
    { pfn: "bad pfn & calc", dir: fh5, app: "Game", name: "Bad" },
  ];
  assert.deepEqual(
    readXbox(list, "C:\\Windows").map((g) => [g.id, g.name, g.exec]),
    [
      ["xbox:Microsoft.624F8B84B80_8wekyb3d8bbwe", "Forza Horizon 5", { file: "C:\\Windows\\explorer.exe", args: ["shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!Microsoft.SunriseBaseGame"] }],
      ["xbox:Microsoft.SeaofThieves_8wekyb3d8bbwe", "Sea of Thieves", { file: "C:\\Windows\\explorer.exe", args: ["shell:AppsFolder\\Microsoft.SeaofThieves_8wekyb3d8bbwe!Game"] }],
    ],
  );
  assert.deepEqual(parseAppxJson('{"pfn":"A_b","dir":"C:\\\\X","app":"","name":null}'), [{ pfn: "A_b", dir: "C:\\X", app: null, name: null, pkg: null }]);
  assert.deepEqual(parseAppxJson("nope"), []);
});

test("Amazon Games: entries removed by Amazon Game Remover, amazon-games://play/<product id>", () => {
  const d = dir("amazon", "Fallout 3");
  const remover = '"C:\\Users\\x\\AppData\\Local\\Amazon Games\\App\\Amazon Game Remover.exe" -m Game -p amzn1.adg.product.1234-ab';
  const reg = [
    key(UN_CU, "AmazonGames/Fallout 3", { DisplayName: "Fallout 3: GOTY", InstallLocation: d, UninstallString: remover }),
    key(UN_CU, "AmazonGames/Gone", { DisplayName: "Gone", InstallLocation: path.join(ROOT, "gone"), UninstallString: remover }),
  ];
  assert.deepEqual(readAmazon(reg).map((g) => [g.id, g.name, g.launch]), [["amazon:amzn1.adg.product.1234-ab", "Fallout 3: GOTY", "amazon-games://play/amzn1.adg.product.1234-ab"]]);
});

test("HoYoPlay: GameInstallPath under HYP\\<version>\\<game code>, the game's own program", () => {
  const gi = dir("hoyo", "Genshin Impact game");
  file("hoyo", "Genshin Impact game", "GenshinImpact.exe");
  const sr = dir("hoyo", "StarRail"); // program missing: skipped
  const root = "HKCU:\\Software\\Cognosphere\\HYP";
  const reg = [
    key(root, "1_0\\hk4e_global", { GameInstallPath: gi }),
    key(root, "1_0\\hkrpg_global", { GameInstallPath: sr }),
    key(root, "1_0\\unknown_global", { GameInstallPath: gi }),
    key(root, "1_0", { language: "fr-fr" }),
  ];
  assert.deepEqual(readHoyo(reg).map((g) => [g.id, g.name, g.exec]), [["hoyoplay:hk4e_global", "Genshin Impact", { file: path.join(gi, "GenshinImpact.exe"), args: [], cwd: gi }]]);
});

test("Roblox: through Bloxstrap when installed, else the newest official player", () => {
  const blox = dir("roblox", "Bloxstrap");
  file("roblox", "Bloxstrap", "Bloxstrap.exe");
  const withBlox = readRoblox([key(UN_CU, "Bloxstrap", { InstallLocation: blox })], path.join(ROOT, "nolocal"));
  assert.deepEqual(withBlox.map((g) => [g.id, g.name, g.exec]), [["roblox:player", "Roblox", { file: path.join(blox, "Bloxstrap.exe"), args: ["-player"], cwd: blox }]]);

  const local = dir("roblox", "Local");
  const old = dir("roblox", "Local", "Roblox", "Versions", "version-old");
  file("roblox", "Local", "Roblox", "Versions", "version-old", "RobloxPlayerBeta.exe");
  dir("roblox", "Local", "Roblox", "Versions", "version-studio"); // Studio only
  fs.utimesSync(old, new Date(1000), new Date(1000));
  const fresh = dir("roblox", "Local", "Roblox", "Versions", "version-new");
  file("roblox", "Local", "Roblox", "Versions", "version-new", "RobloxPlayerBeta.exe");
  const official = readRoblox([], local);
  assert.equal(official[0]?.installDir, fresh);
  assert.equal(official[0]?.exec?.file, path.join(fresh, "RobloxPlayerBeta.exe"));
  assert.deepEqual(readRoblox([], path.join(ROOT, "nolocal")), []);
});

test("RSI Launcher: Star Citizen's folder from the launcher's logs, one tile per channel installed", () => {
  const log = String.raw`{ "t":"x", "[main][info] ": "[PatcherPhase] Delta update completed (SC PTU) in Z:\\Old\\StarCitizen\\PTU" },
{ "t":"y", "[main][info] ": "[PsoCacheGen] started: Z:\\Jeux\\Star Citizen\\StarCitizen\\LIVE\\Bin64\\StarCitizen.exe -PSOCacheGen" }`;
  assert.deepEqual(starCitizenRoots(log), ["Z:\\Old\\StarCitizen", "Z:\\Jeux\\Star Citizen\\StarCitizen"]);

  const appData = dir("rsi", "Roaming");
  const pf = dir("rsi", "Program Files");
  const launcher = file("rsi", "Program Files", "Roberts Space Industries", "RSI Launcher", "RSI Launcher.exe");
  const sc = dir("rsi", "Games", "StarCitizen");
  file("rsi", "Games", "StarCitizen", "LIVE", "Bin64", "StarCitizen.exe");
  file("rsi", "Games", "StarCitizen", "PTU", "Bin64", "StarCitizen.exe");
  dir("rsi", "Games", "StarCitizen", "EPTU"); // empty channel folder: not installed
  fs.mkdirSync(path.join(appData, "rsilauncher", "logs"), { recursive: true });
  fs.writeFileSync(path.join(appData, "rsilauncher", "logs", "log.log"), JSON.stringify({ m: `in ${sc}\\LIVE` }));
  const games = readRsi([], appData, pf);
  assert.deepEqual(
    games.map((g) => [g.id, g.name, g.installDir, g.exec?.file]),
    [
      ["rsi:live", "Star Citizen", path.join(sc, "LIVE"), launcher],
      ["rsi:ptu", "Star Citizen PTU", path.join(sc, "PTU"), launcher],
    ],
  );
  assert.deepEqual(readRsi([], appData, path.join(ROOT, "nopf")), []); // no launcher, no tile
});

test("Minecraft: Prism instances (portable or not) with their playtime, the official launcher, ATLauncher", () => {
  assert.deepEqual(parseCfg('[General]\nname="My, pack"\ntotalTimePlayed=3600\nInstanceDir=Z:/Mc/instances\n'), {
    name: "My, pack",
    totalTimePlayed: "3600",
    InstanceDir: "Z:/Mc/instances",
  });

  const appData = dir("mc", "Roaming");
  const local = dir("mc", "Local");
  const prism = dir("mc", "Local", "Programs", "PrismLauncher");
  const exe = file("mc", "Local", "Programs", "PrismLauncher", "prismlauncher.exe");
  const inst = dir("mc", "Prism data", "instances");
  fs.mkdirSync(path.join(appData, "PrismLauncher"), { recursive: true });
  fs.writeFileSync(path.join(appData, "PrismLauncher", "prismlauncher.cfg"), `InstanceDir=${inst.replace(/\\/g, "/")}\n`);
  const fab = dir("mc", "Prism data", "instances", "fabric");
  fs.writeFileSync(path.join(fab, "instance.cfg"), "name=Fabulously Optimized\ntotalTimePlayed=7200\nlastLaunchTime=1700000000000\n");
  dir("mc", "Prism data", "instances", "_MMC_TEMP");
  dir("mc", "Prism data", "instances", "not-an-instance");

  dir("mc", "Roaming", ".minecraft");
  const pfx86 = dir("mc", "PF86");
  const official = file("mc", "PF86", "Minecraft Launcher", "MinecraftLauncher.exe");

  const atl = dir("mc", "Roaming", "ATLauncher");
  file("mc", "Roaming", "ATLauncher", "ATLauncher.exe");
  const sky = dir("mc", "Roaming", "ATLauncher", "instances", "SkyFactory4");
  fs.writeFileSync(path.join(sky, "instance.json"), JSON.stringify({ launcher: { name: "SkyFactory 4" } }));

  const places = { appData, localAppData: local, programFiles: dir("mc", "PF"), programFilesX86: pfx86 };
  const games = readMinecraft([key(UN_CU, "PrismLauncher", { InstallLocation: prism })], [], places);
  assert.deepEqual(
    games.map((g) => [g.id, g.name, g.exec?.file, g.exec?.args, g.playtimeMin, g.lastPlayed]),
    [
      ["minecraft:java", "Minecraft", official, [], undefined, undefined],
      ["prism:fabric", "Minecraft · Fabulously Optimized", exe, ["--launch", "fabric"], 120, 1700000000000],
      ["atlauncher:SkyFactory4", "Minecraft · SkyFactory 4", path.join(atl, "ATLauncher.exe"), ["--launch", "SkyFactory 4"], undefined, undefined],
    ],
  );
  assert.equal(games[0]!.installDir, path.join(appData, ".minecraft"));

  // The Store launcher when there is no installed one; Xbox never lists it as a game.
  const store = { pfn: "Microsoft.4297127D64EC6_8wekyb3d8bbwe", dir: dir("mc", "WindowsApps", "Launcher"), app: "Minecraft", name: "Minecraft Launcher" };
  const viaStore = readMinecraft([], [store], { ...places, programFilesX86: path.join(ROOT, "none"), localAppData: path.join(ROOT, "none") });
  assert.equal(viaStore[0]!.id, "minecraft:java");
  assert.deepEqual(viaStore[0]!.exec?.args, ["shell:AppsFolder\\Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft"]);
  assert.deepEqual(readXbox([store]), []);
});

test("store art: names match across trademarks, accents and Tom Clancy's", () => {
  assert.equal(normalizeName("Tom Clancy’s Ghost Recon® Breakpoint"), "ghost recon breakpoint");
  assert.equal(normalizeName("Overwatch®"), "overwatch");
  const items = [
    { id: 5026430, name: "Overwatch® Starter Pack" },
    { id: 2357570, name: "Overwatch®" },
  ];
  assert.equal(pickApp("Overwatch", items), 2357570);
  assert.equal(pickApp("Ghost Recon Breakpoint", [{ id: 2231380, name: "Tom Clancy's Ghost Recon® Breakpoint" }]), 2231380);
  assert.equal(pickApp("VALORANT", []), null);
  assert.equal(pickApp("Overwatch 2 Beta", items), null);
  assert.equal(pickApp("x", "nope"), null);
});

test("store art: Star Citizen and Roblox, which Steam does not sell, get their fixed art without a Steam search", async () => {
  const artDir = dir("known-art");
  const asked: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    asked.push(String(url));
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": String(url).endsWith(".jpg") ? "image/jpeg" : "image/png" } });
  }) as typeof fetch;
  try {
    const sc = { id: "rsi:ptu", source: "rsi", name: "Star Citizen PTU", installDir: "C:\\SC\\PTU", art: {} } as unknown as Game;
    const rb = { id: "roblox:player", source: "roblox", name: "Roblox", installDir: "C:\\Roblox", art: {} } as unknown as Game;
    await addStoreArt([sc, rb], artDir);
    assert.ok(asked.every((u) => u.startsWith("https://cdn2.steamgriddb.com/")), "no Steam search");
    assert.equal(asked.length, 6);
    for (const g of [sc, rb]) {
      for (const k of ["cover", "hero", "logo"] as const) assert.ok(g.art[k] && fs.existsSync(g.art[k]!), `${g.name} ${k}`);
    }
    assert.match(sc.art.hero!, /\.jpg$/);
    assert.deepEqual(Object.keys(KNOWN_ART).sort(), ["roblox", "rsi"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
