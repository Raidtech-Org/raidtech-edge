import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileSink } from "../src/log.ts";

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-log-"));

test("rotates an oversized log at start into hub.old.log", () => {
  const dir = tmpDir();
  const file = path.join(dir, "hub.log");
  fs.writeFileSync(file, "z".repeat(2048));
  fileSink(file, 1024)("info", "x");
  assert.equal(fs.readFileSync(path.join(dir, "hub.old.log"), "utf8"), "z".repeat(2048));
  assert.equal(fs.readFileSync(file, "utf8"), "x\n");
});

test("rotates while running", () => {
  const dir = tmpDir();
  const file = path.join(dir, "hub.log");
  const sink = fileSink(file, 1024, 5);
  for (let i = 0; i < 10; i++) sink("info", "a".repeat(300));
  assert.ok(fs.existsSync(path.join(dir, "hub.old.log")));
  assert.ok(fs.statSync(file).size <= 1024 + 301 * 5);
});

test("keeps logging when the rename fails", () => {
  const dir = tmpDir();
  const file = path.join(dir, "hub.log");
  fs.mkdirSync(path.join(dir, "hub.old.log"));
  fs.writeFileSync(path.join(dir, "hub.old.log", "keep"), "1");
  fs.writeFileSync(file, "z".repeat(2048));
  assert.doesNotThrow(() => fileSink(file, 1024)("info", "y"));
  assert.ok(fs.readFileSync(file, "utf8").endsWith("y\n"));
  assert.ok(fs.statSync(file).size < 2048);
});
