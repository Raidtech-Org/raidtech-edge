import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { commandFile, readBattleNet, readGog, readLaunchers, readRiot, readRockstar, readUbisoft, splitArgs, winPath } from "../../../modules/edgeplay/launchers.ts";
import { parseRegJson, type RegKey } from "../../../modules/edgeplay/registry.ts";
import { normalizeName, pickApp } from "../../../modules/edgeplay/storeart.ts";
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
  assert.equal(readLaunchers(reg).length, 1);
  assert.equal(readLaunchers(reg, [steam]).length, 0);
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
