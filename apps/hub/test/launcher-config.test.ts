import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyTarget, defaultConfig, expandEnv, parseConfig } from "../src/modules/launcher/config.ts";

test("classifyTarget", () => {
  assert.equal(classifyTarget("discord://"), "uri");
  assert.equal(classifyTarget("ms-settings:"), "uri");
  assert.equal(classifyTarget("C:\\Windows\\explorer.exe"), "exe");
  assert.equal(classifyTarget("C:\\Users\\me\\Desktop\\Game.lnk"), "file");
  assert.equal(classifyTarget("D:\\Games"), "file");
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
      { id: "ok", label: "OK", target: "calc.exe" },
      { id: "ok", label: "Dup", target: "x" },
      { id: "bad id!", label: "X", target: "x" },
      { id: "noTarget", label: "X" },
      { id: "badArgs", label: "X", target: "x", args: "nope" },
    ],
  });
  assert.deepEqual(items.map((i) => i.id), ["ok"]);
  assert.equal(warnings.length, 4);
  assert.equal(parseConfig(null).items.length, 0);
});

test("default config is valid", () => {
  const { items, warnings } = parseConfig(defaultConfig());
  assert.equal(warnings.length, 0);
  assert.ok(items.length > 0);
});
