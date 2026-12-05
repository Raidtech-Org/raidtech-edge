import assert from "node:assert/strict";
import { test } from "node:test";
import { getCI, parseVdf } from "../../../modules/edgeplay/vdf.ts";
import {
  isTool,
  libraryPaths,
  parseAppManifest,
  parseCollections,
  parsePlaytimes,
  parseRegValue,
  steamLaunchUri,
  updatePending,
} from "../../../modules/edgeplay/steam-parse.ts";

const LIBRARY = `"libraryfolders"
{
\t"0"
\t{
\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"
\t\t"apps"
\t\t{
\t\t\t"228980"\t\t"1234"
\t\t}
\t}
\t"1"
\t{
\t\t"path"\t\t"Z:\\\\SteamLibrary"
\t\t"apps"
\t\t{
\t\t}
\t}
}`;

const ARC = `"AppState"
{
\t"appid"\t\t"1808500"
\t"name"\t\t"ARC Raiders"
\t"StateFlags"\t\t"4"
\t"installdir"\t\t"Arc Raiders"
\t"LastPlayed"\t\t"1796494860"
\t"SizeOnDisk"\t\t"70869992999"
}`;

test("parseVdf reads nested blocks and escapes; getCI is case-insensitive", () => {
  const v = parseVdf(LIBRARY);
  assert.equal(getCI(v, "LibraryFolders", "0", "path"), "C:\\Program Files (x86)\\Steam");
  const m = parseVdf(ARC);
  assert.equal(getCI(m, "appstate", "NAME"), "ARC Raiders");
  assert.equal(getCI(m, "appstate", "nope"), undefined);
  assert.equal(getCI(undefined, "x"), undefined);
});

test("parseVdf skips comments and handles escaped quotes", () => {
  const v = parseVdf('// hi\n"a" { "b" "say \\"x\\"" }');
  assert.equal(getCI(v, "a", "b"), 'say "x"');
});

test("parseVdf throws on unbalanced braces", () => {
  assert.throws(() => parseVdf('"a" {'));
  assert.throws(() => parseVdf('"a" { } }'));
});

test("libraryPaths", () => {
  assert.deepEqual(libraryPaths(LIBRARY), ["C:\\Program Files (x86)\\Steam", "Z:\\SteamLibrary"]);
  assert.deepEqual(libraryPaths("garbage {"), []);
});

test("parseAppManifest", () => {
  assert.deepEqual(parseAppManifest(ARC), {
    appid: "1808500",
    name: "ARC Raiders",
    installdir: "Arc Raiders",
    sizeOnDisk: 70869992999,
    lastPlayed: 1796494860000,
    stateFlags: 4,
  });
});

test("parseAppManifest returns null on a half-written or incomplete file", () => {
  assert.equal(parseAppManifest('"AppState" { "appid" "1"'), null);
  assert.equal(parseAppManifest('"AppState" { "appid" "1" }'), null);
});

test("updatePending", () => {
  assert.equal(updatePending(4), false);
  assert.equal(updatePending(6), true);
  assert.equal(updatePending(1026), true);
});

test("parsePlaytimes", () => {
  const text = `"UserLocalConfigStore"
{
\t"Software"
\t{
\t\t"Valve"
\t\t{
\t\t\t"Steam"
\t\t\t{
\t\t\t\t"Apps"
\t\t\t\t{
\t\t\t\t\t"1808500"
\t\t\t\t\t{
\t\t\t\t\t\t"Playtime"\t\t"1442"
\t\t\t\t\t\t"LastPlayed"\t\t"1796494860"
\t\t\t\t\t}
\t\t\t\t}
\t\t\t}
\t\t}
\t}
}`;
  const p = parsePlaytimes(text);
  assert.deepEqual(p.get("1808500"), { playtimeMin: 1442, lastPlayed: 1796494860000 });
  assert.equal(parsePlaytimes("not vdf {").size, 0);
});

test("parseCollections", () => {
  const text = JSON.stringify([
    ["user-collections.favorite", { value: JSON.stringify({ added: [1808500, 730], removed: [730] }) }],
    ["user-collections.hidden", { value: JSON.stringify({ added: [4890520], removed: [] }) }],
    ["other", { value: "x" }],
  ]);
  const c = parseCollections(text);
  assert.deepEqual([...c.favorites], ["1808500"]);
  assert.deepEqual([...c.hidden], ["4890520"]);
  const bad = parseCollections("not json");
  assert.equal(bad.favorites.size, 0);
  assert.equal(bad.hidden.size, 0);
});

test("isTool", () => {
  assert.equal(isTool("250820", "SteamVR"), true);
  assert.equal(isTool("1", "Steamworks Common Redistributables"), true);
  assert.equal(isTool("1808500", "ARC Raiders"), false);
});

test("steamLaunchUri", () => {
  assert.equal(steamLaunchUri("1808500"), "steam://rungameid/1808500");
});

test("parseRegValue", () => {
  assert.equal(parseRegValue("    RunningAppID    REG_DWORD    0x1b9874\r\n", "RunningAppID"), "1808500");
  assert.equal(
    parseRegValue("HKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    c:/program files (x86)/steam\r\n", "SteamPath"),
    "c:/program files (x86)/steam",
  );
  assert.equal(parseRegValue("    Other    REG_SZ    x\r\n", "SteamPath"), undefined);
});
