import assert from "node:assert/strict";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { inspect } from "node:util";
import { crashHandlers, pipeLines } from "../src/crash.ts";
import { silentLogger, type Logger } from "../src/log.ts";

function fakeLog(throws = false) {
  const errors: string[] = [];
  const log: Logger = {
    ...silentLogger,
    error: (...a: unknown[]) => {
      if (throws) throw new Error("disk full");
      errors.push(a.map((x) => (typeof x === "string" ? x : inspect(x))).join(" "));
    },
  };
  return { log, errors };
}

test("uncaught logs then exits 1", () => {
  const { log, errors } = fakeLog();
  const codes: number[] = [];
  crashHandlers(log, (c) => codes.push(c)).uncaught(new Error("boom"));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /boom/);
  assert.deepEqual(codes, [1]);
});

test("uncaught still exits when logging throws", () => {
  const { log } = fakeLog(true);
  const codes: number[] = [];
  assert.doesNotThrow(() => crashHandlers(log, (c) => codes.push(c)).uncaught(new Error("boom")));
  assert.deepEqual(codes, [1]);
});

test("rejection logs and does not exit", () => {
  const { log, errors } = fakeLog();
  const codes: number[] = [];
  crashHandlers(log, (c) => codes.push(c)).rejection("nope");
  assert.match(errors[0]!, /nope/);
  assert.deepEqual(codes, []);
});

test("pipeLines joins split chunks and flushes the tail", async () => {
  const stream = new PassThrough();
  const lines: string[] = [];
  pipeLines(stream, (l) => lines.push(l));
  stream.write("ab");
  stream.write("c\r\nde");
  stream.write("\n\nf");
  stream.end();
  await once(stream, "end");
  assert.deepEqual(lines, ["abc", "de", "f"]);
});
