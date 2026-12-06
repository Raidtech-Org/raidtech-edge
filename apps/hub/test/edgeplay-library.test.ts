import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseSaved,
  pickSurprise,
  sortGames,
  toViews,
  trackRunning,
  type Saved,
} from "../../../modules/edgeplay/library.ts";
import type { Game, GameView } from "../../../modules/edgeplay/types.ts";

const DAY = 86_400_000;

function game(id: string, extra: Partial<Game> = {}): Game {
  return {
    id,
    source: id.startsWith("epic:") ? "epic" : "steam",
    name: id,
    sizeOnDisk: 1,
    updatePending: false,
    installDir: "C:\\g",
    launch: "x",
    art: {},
    ...extra,
  };
}

function view(id: string, extra: Partial<GameView> = {}): GameView {
  return { id, source: "steam", name: id, sizeOnDisk: 1, updatePending: false, favorite: false, hidden: false, ...extra };
}

const empty = (): Saved => ({ favorites: {}, hidden: {}, sort: "recent", view: "featured", animations: true, consoleKeys: false, sessions: {} });
const art = (f: string) => `/art/${f}`;

test("parseSaved defaults view and animations", () => {
  assert.equal(parseSaved({}).view, "featured");
  assert.equal(parseSaved({}).animations, true);
  const kept = parseSaved({ view: "moons", animations: false });
  assert.equal(kept.view, "moons");
  assert.equal(kept.animations, false);
  const bad = parseSaved({ view: "nope", animations: "yes" });
  assert.equal(bad.view, "featured");
  assert.equal(bad.animations, true);
});

test("parseSaved: console keys off by default, kept when saved, garbage ignored", () => {
  assert.equal(parseSaved({}).consoleKeys, false);
  assert.equal(parseSaved({ consoleKeys: true }).consoleKeys, true);
  assert.equal(parseSaved({ consoleKeys: "yes" }).consoleKeys, false);
});

test("toViews maps header", () => {
  const v = toViews([game("steam:1", { art: { header: "hd.jpg" } }), game("steam:2")], empty(), art);
  assert.equal(v[0]!.header, "/art/hd.jpg");
  assert.equal(v[1]!.header, undefined);
});

test("parseSaved: invalid input gives defaults", () => {
  assert.deepEqual(parseSaved(null), empty());
  assert.deepEqual(parseSaved("nope"), empty());
  assert.deepEqual(parseSaved({ sort: "bogus", favorites: 3, sessions: { a: { lastPlayed: "x" } } }), empty());
});

test("parseSaved: keeps valid data, drops invalid entries", () => {
  const s = parseSaved({
    favorites: { a: true, b: "yes" },
    hidden: { c: false },
    sort: "name",
    sessions: { a: { lastPlayed: 5, playtimeMin: 7 }, b: { lastPlayed: 1 } },
    current: { id: "steam:1", since: 9 },
  });
  assert.deepEqual(s.favorites, { a: true });
  assert.deepEqual(s.hidden, { c: false });
  assert.equal(s.sort, "name");
  assert.deepEqual(s.sessions, { a: { lastPlayed: 5, playtimeMin: 7 } });
  assert.deepEqual(s.current, { id: "steam:1", since: 9 });
  assert.equal(parseSaved({ current: { id: 1 } }).current, undefined);
});

test("toViews: favorite and hidden defaults and overrides", () => {
  const games = [
    game("steam:1", { steamFavorite: true }),
    game("steam:2", { steamHidden: true }),
    game("steam:3", { tool: true }),
    game("steam:4", { steamFavorite: true, steamHidden: true }),
    game("steam:5"),
  ];
  const saved: Saved = { ...empty(), favorites: { "steam:4": false }, hidden: { "steam:2": false, "steam:3": false } };
  const v = toViews(games, saved, art);
  assert.equal(v[0]!.favorite, true);
  assert.equal(v[1]!.hidden, false); // Steam-hidden unhidden by override
  assert.equal(v[2]!.hidden, false); // tool unhidden by override
  assert.equal(v[3]!.favorite, false);
  assert.equal(v[3]!.hidden, true);
  assert.equal(v[4]!.favorite, false);
  assert.equal(v[4]!.hidden, false);
  const d = toViews([game("steam:2", { steamHidden: true }), game("steam:3", { tool: true })], empty(), art);
  assert.equal(d[0]!.hidden, true);
  assert.equal(d[1]!.hidden, true); // tool hidden by default
});

test("toViews: lastPlayed max, playtime fallback, art urls, order kept", () => {
  const games = [
    game("epic:B", { lastPlayed: 100, art: { cover: "c.jpg", hero: "h.jpg" } }),
    game("steam:2", { lastPlayed: 100, playtimeMin: 10 }),
    game("epic:A"),
  ];
  const saved: Saved = {
    ...empty(),
    sessions: {
      "epic:B": { lastPlayed: 500, playtimeMin: 42 },
      "steam:2": { lastPlayed: 50, playtimeMin: 999 },
    },
  };
  const v = toViews(games, saved, (f) => (f === "h.jpg" ? undefined : `/a/${f}`));
  assert.deepEqual(v.map((x) => x.id), ["epic:B", "steam:2", "epic:A"]);
  assert.equal(v[0]!.lastPlayed, 500);
  assert.equal(v[0]!.playtimeMin, 42);
  assert.equal(v[0]!.cover, "/a/c.jpg");
  assert.equal(v[0]!.hero, undefined);
  assert.equal(v[0]!.logo, undefined);
  assert.equal(v[1]!.lastPlayed, 100);
  assert.equal(v[1]!.playtimeMin, 10);
  assert.equal(v[2]!.lastPlayed, undefined);
  assert.equal(v[2]!.playtimeMin, undefined);
});

test("sortGames: running first, then by mode", () => {
  const list = [
    view("b", { name: "Beta", lastPlayed: 10, playtimeMin: 5 }),
    view("a", { name: "alpha", lastPlayed: 30, playtimeMin: 5 }),
    view("n2", { name: "Zed" }),
    view("n1", { name: "Abc" }),
    view("c", { name: "Gamma", lastPlayed: 20, playtimeMin: 100 }),
  ];
  assert.deepEqual(sortGames(list, "recent").map((g) => g.id), ["a", "c", "b", "n1", "n2"]);
  assert.deepEqual(sortGames(list, "playtime").map((g) => g.id), ["c", "a", "b", "n1", "n2"]);
  assert.deepEqual(sortGames(list, "name").map((g) => g.id), ["n1", "a", "b", "c", "n2"]);
  assert.deepEqual(sortGames(list, "name", "c").map((g) => g.id), ["c", "n1", "a", "b", "n2"]);
  assert.deepEqual(list.map((g) => g.id), ["b", "a", "n2", "n1", "c"]); // input untouched
});

test("pickSurprise: eligible only, rand picks by weight", () => {
  const now = 1000 * DAY;
  const list = [
    view("a", { lastPlayed: now }),
    view("hid", { hidden: true }),
    view("run"),
    view("z"),
  ];
  assert.equal(pickSurprise(list, now, "run", () => 0), "a");
  assert.equal(pickSurprise(list, now, "run", () => 0.999), "z");
  for (let i = 0; i < 50; i++) {
    const p = pickSurprise(list, now, "run", () => i / 50);
    assert.ok(p === "a" || p === "z");
  }
  assert.equal(pickSurprise([], now), undefined);
  assert.equal(pickSurprise([view("h", { hidden: true })], now), undefined);
  assert.equal(pickSurprise([view("r")], now, "r"), undefined);
});

test("pickSurprise: weights grow with days since played, capped at 365", () => {
  const now = 1000 * DAY;
  // a: weight 1 (today), b: weight 366 (never played). Total 367.
  const list = [view("a", { lastPlayed: now }), view("b")];
  assert.equal(pickSurprise(list, now, undefined, () => 0.002), "a"); // 0.734 < 1
  assert.equal(pickSurprise(list, now, undefined, () => 0.004), "b"); // 1.468 >= 1
  // very old = capped at 1 + 365 = 366, same as never played
  const old = [view("o", { lastPlayed: now - 5000 * DAY }), view("p", { lastPlayed: now })];
  assert.equal(pickSurprise(old, now, undefined, () => 0.99), "o");
  assert.equal(pickSurprise(old, now, undefined, () => 0.999), "p");
});

test("trackRunning: start, same id, end, switch", () => {
  const s0 = empty();
  const started = trackRunning(s0, "steam:1", 1000);
  assert.equal(started.changed, true);
  assert.deepEqual(started.saved.current, { id: "steam:1", since: 1000 });
  assert.equal(s0.current, undefined); // input not mutated

  const same = trackRunning(started.saved, "steam:1", 5000);
  assert.equal(same.changed, false);
  assert.deepEqual(same.saved.current, { id: "steam:1", since: 1000 });

  const none = trackRunning(empty(), null, 5000);
  assert.equal(none.changed, false);

  const sw = trackRunning(started.saved, "steam:2", 1000 + 30 * 60000);
  assert.equal(sw.changed, true);
  assert.deepEqual(sw.saved.sessions["steam:1"], { lastPlayed: 1000 + 30 * 60000, playtimeMin: 30 });
  assert.deepEqual(sw.saved.current, { id: "steam:2", since: 1000 + 30 * 60000 });
  assert.equal(started.saved.sessions["steam:1"], undefined); // not mutated
});

test("trackRunning: end adds minutes to existing playtime and sets lastPlayed", () => {
  const saved: Saved = { ...empty(), current: { id: "epic:Fortnite", since: 0 } };
  const r = trackRunning(saved, null, 90 * 60000);
  assert.equal(r.changed, true);
  assert.equal(r.saved.current, undefined);
  assert.deepEqual(r.saved.sessions["epic:Fortnite"], { lastPlayed: 90 * 60000, playtimeMin: 90 });
  const again = trackRunning(
    { ...r.saved, current: { id: "epic:Fortnite", since: 100 * 60000 } },
    null,
    130 * 60000,
  );
  assert.equal(again.saved.sessions["epic:Fortnite"]!.playtimeMin, 120);
});

test("trackRunning: restored current with same id keeps since", () => {
  const saved: Saved = { ...empty(), current: { id: "steam:9", since: 42 } };
  const r = trackRunning(saved, "steam:9", 999999);
  assert.equal(r.changed, false);
  assert.equal(r.saved.current!.since, 42);
});

test("trackRunning: a clock gone backward never removes saved playtime", () => {
  const saved: Saved = {
    ...empty(),
    sessions: { "steam:9": { lastPlayed: 1, playtimeMin: 50 } },
    current: { id: "steam:9", since: 100 * 60000 },
  };
  const r = trackRunning(saved, null, 40 * 60000);
  assert.equal(r.saved.sessions["steam:9"]!.playtimeMin, 50);
});
