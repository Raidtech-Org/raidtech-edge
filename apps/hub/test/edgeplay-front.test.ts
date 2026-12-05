import assert from "node:assert/strict";
import { test } from "node:test";
import { FrontHelper } from "../../../modules/edgeplay/front.ts";

const spawned = (h: FrontHelper) => (h as unknown as { child?: unknown }).child !== undefined;

test("after close, the helper answers at once and never starts PowerShell again", async () => {
  const h = new FrontHelper("Q:\\nowhere\\front.ps1");
  h.close();
  assert.equal(await h.running(["C:\\Games\\Foo"]), -1);
  assert.equal(await h.focus({ dirs: ["C:\\Games\\Foo"] }), "closed");
  await h.snap();
  await h.raise({ dirs: ["C:\\Games\\Foo"] }, 10);
  h.warm();
  assert.equal(spawned(h), false);
});
