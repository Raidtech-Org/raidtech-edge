// What the Captuwured Edge shows, without its drawing.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buttonState,
  createNotices,
  FAILED_MS,
  idle,
  ISLAND_MS,
  islandFor,
  kept,
  length,
  linkLost,
  notEnlarged,
  press,
  recordingNow,
  refused,
  SAVED_MS,
  settle,
  SILENT_ENLARGED_MS,
  SILENT_MS,
  when,
  type Presses,
} from "../../../modules/captuwured/viewlogic.ts";
import type { Capture } from "../../../modules/captuwured/types.ts";

const en = (a: string, _b: string) => a;
const clip: Capture = { media: 7, kind: "clip", game: "Doom", taken_at: "2026-12-23 21:04:33", duration_ms: 60_000, favourite: false };
const shot: Capture = { ...clip, media: 8, kind: "screenshot", duration_ms: null };
const T = 1_000_000;
const phase = (p: Presses, button: keyof Presses, now: number) => buttonState(p[button], now).phase;

test("button: working, saved for a moment, then as before", () => {
  let p = press(idle(), "clip", T);
  assert.equal(phase(p, "clip", T + 10), "working");
  assert.equal(phase(p, "screenshot", T + 10), "idle");
  p = settle(p, { capture: clip }, T + 800).presses;
  assert.equal(phase(p, "clip", T + 800), "saved");
  assert.equal(phase(p, "clip", T + 800 + SAVED_MS - 1), "saved");
  assert.equal(phase(p, "clip", T + 800 + SAVED_MS), "idle");
});

test("button: pressed again while it still says saved, it works again", () => {
  let p = settle(press(idle(), "clip", T), { capture: clip }, T + 500).presses;
  p = press(p, "clip", T + 900);
  assert.equal(phase(p, "clip", T + 901), "working");
  p = settle(p, { capture: { ...clip, media: 9 } }, T + 1500).presses;
  assert.equal(phase(p, "clip", T + 1501), "saved");
});

test("button: no answer after 15 s, then as before; a late one still shows", () => {
  let p = press(idle(), "screenshot", T);
  assert.equal(phase(p, "screenshot", T + SILENT_MS - 1), "working");
  assert.equal(phase(p, "screenshot", T + SILENT_MS), "silent");
  assert.equal(phase(p, "screenshot", T + SILENT_MS + FAILED_MS), "idle");
  p = settle(p, { capture: shot }, T + SILENT_MS + 100).presses;
  assert.equal(phase(p, "screenshot", T + SILENT_MS + 101), "saved");
});

test("button: a capture from a hotkey shows on its button too", () => {
  const p = settle(idle(), { capture: shot }, T).presses;
  assert.equal(phase(p, "screenshot", T + 1), "saved");
  assert.equal(phase(p, "clip", T + 1), "idle");
});

test("button: a failure goes to the one that waits, with its reason", () => {
  const waiting = press(press(idle(), "screenshot", T), "clip", T + 5);
  const { presses, claimed } = settle(waiting, { message: "No buffer running" }, T + 100);
  assert.equal(claimed, true);
  assert.deepEqual(buttonState(presses.clip, T + 101), { phase: "failed", message: "No buffer running" });
  assert.equal(phase(presses, "clip", T + 100 + FAILED_MS), "idle");
  assert.equal(phase(presses, "screenshot", T + 101), "working");
  // Nobody waits: said elsewhere.
  const alone = settle(idle(), { message: "disk full" }, T);
  assert.equal(alone.claimed, false);
  assert.equal(phase(alone.presses, "clip", T + 1), "idle");
  // One whose answer never came is no longer waiting.
  const old = settle(press(idle(), "recording", T, { on: true }), { message: "disk full" }, T + SILENT_MS + FAILED_MS);
  assert.equal(old.claimed, false);
  assert.equal(phase(old.presses, "recording", T + SILENT_MS + FAILED_MS), "idle");
  // Refused at once.
  const no = refused(press(idle(), "recording", T), "recording", "The engine isn't running", T + 1);
  assert.deepEqual(buttonState(no.recording, T + 2), { phase: "failed", message: "The engine isn't running" });
});

test("button: an enlarged screenshot has its own button, more time, and says when it is a normal one", () => {
  const p = press(idle(), "hotsample", T, { factor: 3 });
  assert.equal(phase(p, "hotsample", T + SILENT_MS + 1), "working");
  assert.equal(phase(p, "hotsample", T + SILENT_ENLARGED_MS), "silent");
  const saved = settle(p, { capture: shot }, T + 100).presses;
  assert.equal(phase(saved, "hotsample", T + 101), "saved");
  assert.equal(phase(saved, "screenshot", T + 101), "idle");
  assert.deepEqual([saved.hotsample.factor, saved.hotsample.plain], [3, undefined]);
  // A clip saved meanwhile is not it.
  assert.equal(phase(settle(p, { capture: clip }, T + 50).presses, "hotsample", T + 51), "working");
  // The game did not follow: said for longer.
  const plain = settle(notEnlarged(p, T + 50), { capture: shot }, T + 100).presses;
  assert.equal(plain.hotsample.plain, true);
  assert.equal(phase(plain, "hotsample", T + 100 + SAVED_MS), "saved");
  assert.equal(phase(plain, "hotsample", T + 100 + FAILED_MS), "idle");
  // A hotkey's: nothing waits here.
  assert.deepEqual(notEnlarged(idle(), T), idle());
  // The factor of a failure is kept, for its button.
  assert.equal(settle(p, { message: "busy" }, T + 9).presses.hotsample.factor, 3);
});

test("button: the recording, done once the state says so", () => {
  const p = press(idle(), "recording", T, { on: true });
  assert.equal(phase(recordingNow(p, false), "recording", T + 10), "working");
  assert.equal(phase(recordingNow(p, true), "recording", T + 10), "idle");
  // It fails to start: the reason stays although the state did not change.
  const failed = settle(p, { message: "no encoder" }, T + 20).presses;
  assert.equal(phase(recordingNow(failed, false), "recording", T + 30), "failed");
});

test("button: a lost link ends what was waiting", () => {
  let p = press(press(idle(), "clip", T), "recording", T, { on: false });
  p = linkLost(p);
  assert.equal(phase(p, "clip", T + 1), "idle");
  assert.equal(phase(p, "recording", T + 1), "idle");
});

test("island: 5 s, and a new one for each capture", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let changes = 0;
  const notices = createNotices(() => changes++);
  const spec = () => islandFor(notices.current, { tr: en, picture: (c) => `pic/${c.media}`, icon: () => null as never });
  assert.equal(spec(), null);
  notices.show({ capture: clip });
  const first = spec()!;
  assert.deepEqual(
    { title: first.title, subtitle: first.subtitle, leading: first.leading, priority: first.priority, notify: first.notify, progress: first.progress, tone: first.tone },
    { title: "Clip saved", subtitle: "Doom", leading: { image: "pic/7" }, priority: "info", notify: true, progress: ISLAND_MS, tone: undefined },
  );
  t.mock.timers.tick(ISLAND_MS - 1);
  // The same capture again (a clip saved twice in a row): still another island, with its own 5 s.
  notices.show({ capture: clip });
  assert.notEqual(spec()!.key, first.key);
  t.mock.timers.tick(ISLAND_MS - 1);
  assert.ok(spec());
  t.mock.timers.tick(1);
  assert.equal(spec(), null);
  assert.equal(changes, 3);

  notices.show({ capture: shot });
  assert.equal(spec()!.title, "Screenshot saved");
  notices.show({ message: "No buffer running" });
  const failed = spec()!;
  assert.deepEqual([failed.tone, failed.title, failed.subtitle, "icon" in failed.leading!], ["danger", "Captuwured", "No buffer running", true]);
  notices.clear();
  assert.equal(spec(), null);
});

test("texts: lengths and times", () => {
  assert.equal(length(60_000), "1:00");
  assert.equal(length(5_400), "0:05");
  assert.equal(length(3_725_000), "1:02:05");
  assert.equal(length(null), "");
  assert.equal(kept(60, en), "60 seconds");
  assert.equal(kept(120, en), "2 minutes");
  assert.equal(kept(90, en), "90 seconds");
  assert.equal(kept(300, en), "5 minutes");
  const now = new Date(2026, 11, 23, 22, 0);
  assert.equal(when("2026-12-23 21:04:33", now, "en-US", en), "21:04");
  assert.equal(when("2026-12-22 09:30:00", now, "en-US", en), "Yesterday, 09:30");
  assert.match(when("2026-12-20 09:30:00", now, "en-US", en), /^Dec 20, 09:30$/);
  assert.match(when("2025-12-20 09:30:00", now, "en-US", en), /2025/);
  assert.equal(when("?", now, "en-US", en), "");
});
