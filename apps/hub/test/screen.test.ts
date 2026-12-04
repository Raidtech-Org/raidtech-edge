import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isIcueInstalled } from "../src/screen/index.ts";

test("iCUE detection: Corsair\\<iCUE folder>\\iCUE.exe", () => {
  const pf = fs.mkdtempSync(path.join(os.tmpdir(), "raidtech-pf-"));
  try {
    assert.equal(isIcueInstalled(pf), false, "no Corsair folder");
    fs.mkdirSync(path.join(pf, "Corsair", "Corsair Device Control Service"), { recursive: true });
    assert.equal(isIcueInstalled(pf), false, "other Corsair software only");
    const icue = path.join(pf, "Corsair", "Corsair iCUE5 Software");
    fs.mkdirSync(icue);
    assert.equal(isIcueInstalled(pf), false, "leftover folder without iCUE.exe");
    fs.writeFileSync(path.join(icue, "iCUE.exe"), "");
    assert.equal(isIcueInstalled(pf), true);
  } finally {
    fs.rmSync(pf, { recursive: true, force: true });
  }
});
