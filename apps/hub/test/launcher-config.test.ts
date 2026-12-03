import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appUserModelId,
  arrange,
  classifyTarget,
  defaultConfig,
  expandEnv,
  favoritesFirst,
  fileFromRegistryValue,
  findStartApp,
  makeId,
  parseConfig,
  processHints,
  uriScheme,
  usefulStartApps,
  windowClasses,
  type LauncherEntry,
} from "../src/modules/launcher/config.ts";

test("classifyTarget", () => {
  assert.equal(classifyTarget("discord://"), "uri");
  assert.equal(classifyTarget("ms-settings:"), "uri");
  assert.equal(classifyTarget("C:\\Windows\\explorer.exe"), "exe");
  assert.equal(classifyTarget("C:\\Users\\me\\Desktop\\Game.lnk"), "file");
  assert.equal(classifyTarget("D:\\Games"), "file");
  assert.equal(classifyTarget("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"), "app");
  assert.equal(classifyTarget("shell:appsfolder\\com.squirrel.Discord.Discord"), "app");
  assert.equal(uriScheme("Steam://open/main"), "steam");
  assert.equal(uriScheme("shell:AppsFolder\\x"), undefined);
});

test("expandEnv is case-insensitive and keeps unknown vars", () => {
  const env = { WINDIR: "C:\\Windows", "ProgramFiles(x86)": "C:\\PF86" };
  assert.equal(expandEnv("%windir%\\explorer.exe", env), "C:\\Windows\\explorer.exe");
  assert.equal(expandEnv("%ProgramFiles(x86)%\\Steam", env), "C:\\PF86\\Steam");
  assert.equal(expandEnv("%NOPE%\\x", env), "%NOPE%\\x");
});

test("parseConfig keeps valid items and reports invalid ones", () => {
  const { items, warnings } = parseConfig({
    items: [
      { id: "ok", label: "OK", target: "calc.exe", favorite: true },
      { id: "ok", label: "Dup", target: "x" },
      { id: "bad id!", label: "X", target: "x" },
      { id: "noTarget", label: "X" },
      { id: "badArgs", label: "X", target: "x", args: "nope" },
      { id: "badFav", label: "X", target: "x", favorite: "yes" },
    ],
  });
  assert.deepEqual(items, [{ id: "ok", label: "OK", target: "calc.exe", favorite: true }]);
  assert.equal(warnings.length, 5);
  assert.equal(parseConfig(null).items.length, 0);
});

test("default config is valid, from the Start menu or static", () => {
  for (const cfg of [
    defaultConfig(),
    defaultConfig([
      { name: "Calculatrice", appId: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" },
      { name: "Discord", appId: "com.squirrel.Discord.Discord" },
    ]),
  ]) {
    const { items, warnings } = parseConfig(cfg);
    assert.equal(warnings.length, 0);
    assert.ok(items.length > 0);
  }
  const local = defaultConfig([{ name: "Calculatrice", appId: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" }]);
  assert.deepEqual(local.items.map((i) => [i.id, i.label, i.target]), [
    ["calculatrice", "Calculatrice", "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"],
  ]);
});

test("fileFromRegistryValue", () => {
  assert.equal(fileFromRegistryValue('"C:\\D\\Discord.exe",-1'), "C:\\D\\Discord.exe");
  assert.equal(fileFromRegistryValue('"C:\\Program Files (x86)\\Steam\\steam.exe" -- "%1"'), "C:\\Program Files (x86)\\Steam\\steam.exe");
  assert.equal(fileFromRegistryValue("C:\\Tools\\app.exe,0"), "C:\\Tools\\app.exe");
  assert.equal(fileFromRegistryValue("rundll32 something"), undefined);
});

test("processHints and appUserModelId", () => {
  const e = (target: string, process?: string): LauncherEntry => ({ id: "x", label: "X", target, process });
  assert.deepEqual(processHints(e("C:\\Games\\Game.exe")), ["Game"]);
  assert.deepEqual(processHints(e("shell:AppsFolder\\com.squirrel.Discord.Discord")), ["Discord"]);
  assert.deepEqual(processHints(e("shell:AppsFolder\\{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}\\Steam\\Steam.exe")), ["Steam"]);
  assert.deepEqual(processHints(e("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")), []);
  assert.deepEqual(processHints(e("%WINDIR%\\explorer.exe")), []);
  assert.deepEqual(processHints(e("spotify:", "Spotify.exe")), ["Spotify"]);
  assert.equal(appUserModelId(e("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")), "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App");
  assert.equal(appUserModelId(e("shell:AppsFolder\\{GUID}\\Steam\\Steam.exe")), undefined);
  assert.equal(appUserModelId(e("discord://")), undefined);
  assert.deepEqual(windowClasses(e("%WINDIR%\\explorer.exe")), ["CabinetWClass"]);
  assert.deepEqual(windowClasses(e("shell:AppsFolder\\Microsoft.Windows.Explorer")), ["CabinetWClass"]);
  assert.deepEqual(windowClasses(e("shell:AppsFolder\\com.squirrel.Discord.Discord")), []);
});

test("makeId", () => {
  assert.equal(makeId("Adobe Photoshop 2026", []), "adobe-photoshop-2026");
  assert.equal(makeId("Paramètres", []), "parametres");
  assert.equal(makeId("Discord", ["discord", "discord-2"]), "discord-3");
  assert.equal(makeId("★★", []), "app");
});

test("arrange applies order and favorites, keeps the others", () => {
  const entries: LauncherEntry[] = ["a", "b", "c", "d"].map((id) => ({ id, label: id, target: id }));
  entries[0]!.favorite = true;
  const out = arrange(entries, [
    { id: "c", favorite: true },
    { id: "a", favorite: false },
    { id: "zzz", favorite: true },
    { id: "b", favorite: false },
  ]);
  assert.deepEqual(out.map((e) => [e.id, !!e.favorite]), [
    ["c", true],
    ["a", false],
    ["b", false],
    ["d", false],
  ]);
  assert.equal("favorite" in out[1]!, false);
  assert.deepEqual(favoritesFirst([{ id: 1 }, { id: 2, favorite: true }, { id: 3 }]).map((i) => i.id), [2, 1, 3]);
});

test("Start menu filtering and lookup", () => {
  const apps = usefulStartApps([
    { name: "Steam Support Center", appId: "http://support.steampowered.com/" },
    { name: "7-Zip Help", appId: "C:\\7zip\\7-zip.chm" },
    { name: "Uninstall Foo", appId: "C:\\Foo\\unins000.exe" },
    { name: "zed", appId: "Zed" },
    { name: "Paramètres", appId: "windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel" },
    { name: "Discord", appId: "com.squirrel.Discord.Discord" },
    { name: "Discord dup", appId: "COM.SQUIRREL.DISCORD.DISCORD" },
  ]);
  assert.deepEqual(apps.map((a) => a.name), ["Discord", "Paramètres", "zed"]);
  assert.equal(findStartApp(apps, "parametres")?.appId.startsWith("windows."), true);
  assert.equal(findStartApp(apps, "nope"), undefined);
});
