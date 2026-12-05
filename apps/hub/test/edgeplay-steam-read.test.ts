import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { findSteamArt, readSteam } from "../../../modules/edgeplay/steam.ts";

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "edgeplay-steam-"));
}

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const esc = (p: string) => p.replace(/\\/g, "\\\\");

function manifest(appid: string, name: string, installdir: string): string {
  return `"AppState"
{
	"appid"		"${appid}"
	"Universe"		"1"
	"name"		"${name}"
	"StateFlags"		"4"
	"installdir"		"${installdir}"
	"LastPlayed"		"1700000000"
	"SizeOnDisk"		"123456"
}`;
}

test("readSteam(null) returns no games", async () => {
  assert.deepEqual(await readSteam(null), []);
});

test("readSteam reads installed games, skipping missing libraries and half-written manifests", async () => {
  const root = tmp();
  try {
    const steam = path.join(root, "Steam");
    // Same folder as the Steam path but in different case, plus a library that does not exist.
    write(
      path.join(steam, "steamapps", "libraryfolders.vdf"),
      `"libraryfolders"
{
	"0"
	{
		"path"		"${esc(steam.toUpperCase())}"
	}
	"1"
	{
		"path"		"${esc(steam)}"
	}
	"2"
	{
		"path"		"Q:\\\\Nope"
	}
}`,
    );
    write(path.join(steam, "steamapps", "appmanifest_1808500.acf"), manifest("1808500", "ARC Raiders", "Arc Raiders"));
    write(path.join(steam, "steamapps", "appmanifest_999.acf"), `"AppState"\n{\n\t"appid"\t\t"999"\n\t"name"\t\t"Half`);
    write(
      path.join(steam, "userdata", "42", "config", "localconfig.vdf"),
      `"UserLocalConfigStore"
{
	"Software"
	{
		"Valve"
		{
			"Steam"
			{
				"apps"
				{
					"1808500"
					{
						"Playtime"		"1442"
						"LastPlayed"		"1800000000"
					}
				}
			}
		}
	}
}`,
    );
    write(
      path.join(steam, "userdata", "42", "config", "cloudstorage", "cloud-storage-namespace-1.json"),
      JSON.stringify([["user-collections.favorite", { value: JSON.stringify({ added: [1808500] }) }]]),
    );
    fs.mkdirSync(path.join(steam, "appcache", "librarycache", "1808500", "abc"), { recursive: true });
    write(path.join(steam, "appcache", "librarycache", "1808500", "abc", "library_600x900.jpg"), "x");

    const games = await readSteam({ steamPath: steam, userId: "42" });
    assert.equal(games.length, 1);
    const g = games[0]!;
    assert.equal(g.id, "steam:1808500");
    assert.equal(g.source, "steam");
    assert.equal(g.name, "ARC Raiders");
    assert.equal(g.playtimeMin, 1442);
    assert.equal(g.lastPlayed, 1800000000 * 1000);
    assert.equal(g.steamFavorite, true);
    assert.equal(g.steamHidden, false);
    assert.equal(g.launch, "steam://rungameid/1808500");
    assert.ok(g.installDir.endsWith(path.join("steamapps", "common", "Arc Raiders")));
    assert.ok(g.art.cover?.endsWith("library_600x900.jpg"));
    assert.equal(g.art.hero, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readSteam works without libraryfolders.vdf or userId, and flags tools", async () => {
  const root = tmp();
  try {
    write(path.join(root, "steamapps", "appmanifest_250820.acf"), manifest("250820", "SteamVR", "SteamVR"));
    const games = await readSteam({ steamPath: root });
    assert.equal(games.length, 1);
    assert.equal(games[0]!.tool, true);
    assert.equal(games[0]!.playtimeMin, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readSteam skips a manifest with no install folder (it would match every game of the library)", async () => {
  const root = tmp();
  try {
    write(path.join(root, "steamapps", "appmanifest_10.acf"), manifest("10", "Empty", ""));
    write(path.join(root, "steamapps", "appmanifest_11.acf"), manifest("11", "Dot", "."));
    write(path.join(root, "steamapps", "appmanifest_12.acf"), manifest("12", "Good", "Good"));
    const games = await readSteam({ steamPath: root });
    assert.deepEqual(games.map((g) => g.id), ["steam:12"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("findSteamArt finds hashed subfolder and old flat names", () => {
  const root = tmp();
  try {
    const cache = path.join(root, "appcache", "librarycache");
    write(path.join(cache, "1808500", "deadbeef", "library_600x900.jpg"), "x");
    write(path.join(cache, "1808500_library_hero.jpg"), "x");
    assert.ok(findSteamArt(root, "1808500", "cover")?.endsWith("library_600x900.jpg"));
    assert.equal(
      findSteamArt(root, "1808500", "hero"),
      path.join(cache, "1808500_library_hero.jpg"),
    );
    assert.equal(findSteamArt(root, "1808500", "logo"), undefined);
    assert.equal(findSteamArt(root, "1", "logo"), undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("header art: exact name, localized name, none", () => {
  const root = tmp();
  try {
    const cache = path.join(root, "appcache", "librarycache");
    write(path.join(cache, "1", "h", "library_header.jpg"), "x");
    write(path.join(cache, "2", "h", "library_header_french.jpg"), "x");
    write(path.join(cache, "3", "h", "library_hero.jpg"), "x");
    assert.ok(findSteamArt(root, "1", "header")?.endsWith("library_header.jpg"));
    assert.ok(findSteamArt(root, "2", "header")?.endsWith("library_header_french.jpg"));
    assert.equal(findSteamArt(root, "3", "header"), undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readSteam sets art.header", async () => {
  const root = tmp();
  try {
    write(path.join(root, "steamapps", "appmanifest_7.acf"), manifest("7", "Hdr", "Hdr"));
    write(path.join(root, "appcache", "librarycache", "7", "h", "library_header.jpg"), "x");
    const games = await readSteam({ steamPath: root });
    assert.ok(games[0]!.art.header?.endsWith("library_header.jpg"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("findSteamArt: capsule-only cover, localized names, hero ignores blur", () => {
  const root = tmp();
  try {
    const cache = path.join(root, "appcache", "librarycache");
    write(path.join(cache, "1091500", "h1", "library_capsule.jpg"), "x");
    write(path.join(cache, "1091500", "h1", "library_hero.jpg"), "x");
    assert.ok(findSteamArt(root, "1091500", "cover")?.endsWith("library_capsule.jpg"));
    assert.ok(findSteamArt(root, "1091500", "hero")?.endsWith("library_hero.jpg"));

    for (const n of ["library_capsule_french.jpg", "logo_french.png", "library_header_french.jpg", "library_hero_blur_french.jpg"]) {
      write(path.join(cache, "553850", "h2", n), "x");
    }
    assert.ok(findSteamArt(root, "553850", "cover")?.endsWith("library_capsule_french.jpg"));
    assert.ok(findSteamArt(root, "553850", "logo")?.endsWith("logo_french.png"));
    assert.equal(findSteamArt(root, "553850", "hero"), undefined);
    write(path.join(cache, "553850", "h2", "library_hero.jpg"), "x");
    assert.ok(findSteamArt(root, "553850", "hero")?.endsWith("library_hero.jpg"));

    // Preference: library_600x900 beats library_capsule.
    write(path.join(cache, "1091500", "h1", "library_600x900.jpg"), "x");
    assert.ok(findSteamArt(root, "1091500", "cover")?.endsWith("library_600x900.jpg"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readSteam: the manifest's LastPlayed wins when larger than localconfig's", async () => {
  const root = tmp();
  try {
    write(path.join(root, "steamapps", "appmanifest_5.acf"), manifest("5", "Game", "Game"));
    write(
      path.join(root, "userdata", "7", "config", "localconfig.vdf"),
      `"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { "5" { "Playtime" "10" "LastPlayed" "1600000000" } } } } } }`,
    );
    const games = await readSteam({ steamPath: root, userId: "7" });
    assert.equal(games[0]!.lastPlayed, 1700000000 * 1000);
    assert.equal(games[0]!.playtimeMin, 10);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});