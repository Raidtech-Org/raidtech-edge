import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAgo, formatClock, formatDuration, formatSize } from "../../../modules/edgeplay/format.ts";

const GB = 1024 ** 3;
const DAY = 86_400_000;

test("formatDuration: minutes, then hours and padded minutes", () => {
  assert.equal(formatDuration(0), "0 min");
  assert.equal(formatDuration(12), "12 min");
  assert.equal(formatDuration(59), "59 min");
  assert.equal(formatDuration(60), "1 h 00");
  assert.equal(formatDuration(185), "3 h 05");
  assert.equal(formatDuration(12_345), "205 h 45");
});

test("formatClock: m:ss under an hour, h:mm:ss after", () => {
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(7_000), "0:07");
  assert.equal(formatClock(7_999), "0:07");
  assert.equal(formatClock(3_599_000), "59:59");
  assert.equal(formatClock(3_600_000), "1:00:00");
  assert.equal(formatClock(4_325_000), "1:12:05");
  assert.equal(formatClock(-5_000), "0:00");
});

test("formatSize: GB with one decimal, MB below, French separators and units", () => {
  assert.equal(formatSize(70.9 * GB, "en"), "70.9 GB");
  assert.equal(formatSize(70.9 * GB, "fr"), "70,9 Go");
  assert.equal(formatSize(1 * GB, "en"), "1.0 GB");
  assert.equal(formatSize(512 * 1024 ** 2, "en"), "512 MB");
  assert.equal(formatSize(512 * 1024 ** 2, "fr"), "512 Mo");
  assert.equal(formatSize(0, "en"), "0 MB");
});

test("formatAgo: today, yesterday, days, then weeks, months, years", () => {
  const now = Date.UTC(2026, 11, 5, 12);
  assert.equal(formatAgo(now - 3_600_000, now, "en"), "Today");
  assert.equal(formatAgo(now - 3_600_000, now, "fr"), "Aujourd'hui");
  assert.equal(formatAgo(now - DAY, now, "en"), "Yesterday");
  assert.equal(formatAgo(now - DAY, now, "fr"), "Hier");
  assert.equal(formatAgo(now - 3 * DAY, now, "en"), "3 days ago");
  assert.equal(formatAgo(now - 3 * DAY, now, "fr"), "Il y a 3 jours");
  assert.equal(formatAgo(now - 15 * DAY, now, "en"), "2 weeks ago");
  assert.equal(formatAgo(now - 60 * DAY, now, "fr"), "Il y a 2 mois");
  assert.equal(formatAgo(now - 400 * DAY, now, "en"), "1 year ago");
  assert.equal(formatAgo(now + DAY, now, "en"), "Today");
});
