import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import createDiverLinkModule from "../../../modules/helldivers/hub.ts";
import { compactPlanets, titleCase } from "../../../modules/helldivers/names.ts";
import { diff, orderPlanets, readFronts, readNews, readOrder, type Names, type RawAssignment, type RawStatus } from "../../../modules/helldivers/war.ts";
import type { HdState } from "../../../modules/helldivers/types.ts";
import { silentLogger } from "../src/log.ts";

const names: Names = { "67": ["Tarsh", "Tarsh", "Marspira"], "111": ["Duma Tyr", "Duma Tyr", "Nanos"], "112": ["Vernen Wells", "Vernen Wells", "Hydra"], "200": ["Matar Bay", "Baie de Matar", "Andromeda"] };

const status = (over: Partial<RawStatus> = {}): RawStatus => ({
  warId: 801,
  time: 1000,
  planetStatus: [
    { index: 67, owner: 1, health: 1_300_000, regenPerSecond: 0, players: 4669 },
    { index: 112, owner: 3, health: 250_000, regenPerSecond: 8.333333, players: 27793 },
    { index: 200, owner: 1, health: 1_600_000, regenPerSecond: 0, players: 2650 },
  ],
  campaigns: [
    { id: 1, planetIndex: 112, type: 0, race: 1 },
    { id: 2, planetIndex: 67, type: 4, race: 3 },
    { id: 3, planetIndex: 200, type: 4, race: 3 },
  ],
  planetEvents: [
    { id: 5774, planetIndex: 67, eventType: 1, race: 3, health: 2_600_000, maxHealth: 2_600_000, expireTime: 4600, campaignId: 2 },
    { id: 5773, planetIndex: 200, eventType: 1, race: 3, health: 437_500, maxHealth: 1_750_000, expireTime: 2000, campaignId: 3 },
  ],
  ...over,
});

const order: RawAssignment = {
  id32: 1718331013,
  progress: [1, 0, 600_000],
  expiresIn: 3600,
  setting: {
    overrideTitle: "MAJOR ORDER",
    overrideBrief: "Hold <i=1>Tarsh</i>.",
    tasks: [
      { type: 13, values: [1, 1, 67], valueTypes: [3, 11, 12] },
      { type: 11, values: [1, 1, 112], valueTypes: [3, 11, 12] },
      { type: 3, values: [2, 1_000_000, 0], valueTypes: [1, 3, 12] },
    ],
    reward: { type: 1, amount: 45 },
  },
};

test("titleCase: the game's upper-case names in title case, small words and numerals kept", () => {
  assert.equal(titleCase("BAIE DE MATAR"), "Baie de Matar");
  assert.equal(titleCase("PÉRIPLE DE L'ANGE"), "Périple de l'Ange");
  assert.equal(titleCase("ANGEL'S VENTURE"), "Angel's Venture");
  assert.equal(titleCase("CHARBAL-VII"), "Charbal-VII");
  assert.equal(titleCase("RD-4"), "RD-4");
  assert.equal(titleCase("KLEN DAHTH II"), "Klen Dahth II");
  assert.equal(titleCase("SUPER EARTH"), "Super Earth");
  assert.deepEqual(compactPlanets({ "0": { name: "SUPER EARTH", sector: "Sol", names: { "en-US": "SUPER EARTH", "fr-FR": "SUPER-TERRE" } } }), { "0": ["Super Earth", "Super-Terre", "Sol"] });
});

test("readOrder: tasks worded with their planet, counts kept, done when reached", () => {
  const o = readOrder(order, 10_000, names, "en")!;
  assert.equal(o.title, "Major order");
  assert.equal(o.endsAt, 10_000 + 3_600_000);
  assert.equal(o.medals, 45);
  assert.deepEqual(
    o.tasks.map((t) => [t.label, t.done, t.goal]),
    [
      ["Hold Tarsh", true, undefined],
      ["Liberate Vernen Wells", false, undefined],
      ["Kill Terminids", false, 1_000_000],
    ],
  );
  assert.equal(readOrder(order, 0, names, "fr")!.tasks[2]!.label, "Éliminer des Terminides");
  assert.deepEqual(orderPlanets(order), [67, 112]);
  assert.equal(readOrder(undefined, 0, names, "en"), null);
});

test("readFronts: defenses then the order's planets then the busiest, progress and deadlines", () => {
  const epoch = 1_000_000;
  const f = readFronts(status(), { planetInfos: [{ index: 112, maxHealth: 1_000_000, sector: 0 }] }, epoch, names, "fr", [67, 112]);
  assert.deepEqual(
    f.map((x) => [x.name, x.kind, x.enemy, x.inOrder]),
    [
      ["Tarsh", "defense", 3, true],
      ["Vernen Wells", "liberation", 3, true],
      ["Baie de Matar", "defense", 3, false],
    ],
  );
  assert.equal(f[0]!.progress, 0);
  assert.equal(f[0]!.endsAt, epoch + 4_600_000);
  assert.equal(f[1]!.progress, 0.75);
  assert.ok(Math.abs(f[1]!.regen - 0.03) < 1e-6); // 8.33 HP/s of 1 M = 3 % an hour
  assert.equal(f[2]!.progress, 0.75);
});

test("readNews: newest first, on the local clock", () => {
  const n = readNews([{ id: 1, published: 10, message: "old" }, { id: 2, published: 20, message: "new" }, { id: 3, published: 30, message: "  " }], 5000);
  assert.deepEqual(n, [
    { id: 2, at: 25_000, text: "new" },
    { id: 1, at: 15_000, text: "old" },
  ]);
});

test("diff: nothing is news at the first look; then orders, defenses, results and liberations", () => {
  const first = diff(undefined, status(), order, names, "en", 1);
  assert.deepEqual(first.alerts, []);
  // A new order, Matar Bay's defense over and held, a new defense on Duma Tyr, Vernen Wells liberated.
  const next = status({
    planetStatus: [
      { index: 67, owner: 1, health: 1_300_000, regenPerSecond: 0, players: 1 },
      { index: 112, owner: 1, health: 1_000_000, regenPerSecond: 0, players: 1 },
      { index: 200, owner: 1, health: 1_600_000, regenPerSecond: 0, players: 1 },
      { index: 111, owner: 1, health: 1_000_000, regenPerSecond: 0, players: 1 },
    ],
    campaigns: [
      { id: 2, planetIndex: 67, type: 4, race: 3 },
      { id: 4, planetIndex: 111, type: 4, race: 3 },
    ],
    planetEvents: [
      { id: 5774, planetIndex: 67, eventType: 1, race: 3, health: 1, maxHealth: 2, expireTime: 4600, campaignId: 2 },
      { id: 5775, planetIndex: 111, eventType: 1, race: 3, health: 1, maxHealth: 2, expireTime: 4600, campaignId: 4 },
    ],
  });
  const d = diff(first.known, next, { ...order, id32: 42 }, names, "en", 60_000);
  assert.deepEqual(
    d.alerts.map((a) => [a.kind, a.title]),
    [
      ["order", "Hold Tarsh (+2)"],
      ["defense", "Duma Tyr"],
      ["held", "Matar Bay"],
      ["liberated", "Vernen Wells"],
    ],
  );
  // The same look again: nothing new.
  assert.deepEqual(diff(d.known, next, { ...order, id32: 42 }, names, "en", 120_000).alerts, []);
  // A defense lost: the planet went to the enemy.
  const lost = status({ planetStatus: [{ index: 67, owner: 3, health: 1, regenPerSecond: 0, players: 0 }], campaigns: [], planetEvents: [] });
  assert.deepEqual(
    diff(d.known, lost, { ...order, id32: 42 }, names, "en", 180_000).alerts.map((a) => [a.kind, a.title]),
    [
      ["lost", "Tarsh"],
      ["lost", "Duma Tyr"],
    ],
  );
});

test("hub: the war from the game's servers, settings kept, alerts filtered by them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hd2-"));
  const real = globalThis.fetch;
  const seen: string[] = [];
  let round = 0;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    seen.push(u);
    const lang = (init?.headers as Record<string, string>)["Accept-Language"];
    assert.ok(lang === "en-US" || lang === "fr-FR");
    const body = u.endsWith("/WarID")
      ? { id: 801 }
      : u.endsWith("/WarInfo")
        ? { planetInfos: [{ index: 112, maxHealth: 1_000_000, sector: 0 }] }
        : u.endsWith("/Status")
          ? round++ === 0
            ? status()
            : status({ planetEvents: [...status().planetEvents, { id: 9, planetIndex: 112, eventType: 1, race: 3, health: 1, maxHealth: 2, expireTime: 5000, campaignId: 1 }] })
          : u.includes("/Assignment/")
            ? [order]
            : u.includes("/NewsFeed/")
              ? [{ id: 1, published: 900, message: "<i=3>NEWS</i>" }]
              : null;
    if (u.startsWith("https://raw.githubusercontent.com")) return new Response("{}", { status: 200 });
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("", { status: 404 });
  }) as typeof fetch;
  const events: unknown[] = [];
  try {
    const m = createDiverLinkModule();
    await m.start!({ log: silentLogger, dir, broadcast: (_e, p) => events.push(p), clientCount: () => 0 });
    let s = (await m.handle("refresh", {})) as HdState;
    assert.equal(s.source, "arrowhead");
    assert.equal(s.order?.tasks.length, 3);
    assert.equal(s.fronts.length, 3);
    assert.equal(s.news[0]?.text, "<i=3>NEWS</i>");
    assert.deepEqual(s.alerts, []);
    assert.ok(seen.some((u) => u.includes("/NewsFeed/801?fromTimestamp=")));
    s = (await m.handle("refresh", {})) as HdState;
    assert.deepEqual(s.alerts.map((a) => [a.kind, a.title]), [["defense", "Vernen Wells"]]);
    s = (await m.handle("settings", { defense: false })) as HdState;
    assert.equal(s.settings.defense, false);
    assert.deepEqual(s.alerts, []);
    m.stop?.();
    // A restart finds the war, the settings and what was already seen.
    const again = createDiverLinkModule();
    await again.start!({ log: silentLogger, dir, broadcast: () => {}, clientCount: () => 0 });
    s = (await again.handle("state", {})) as HdState;
    assert.equal(s.fronts.length, 3);
    assert.equal(s.fronts.find((f) => f.index === 112)?.kind, "defense");
    assert.equal(s.settings.defense, false);
    again.stop?.();
  } finally {
    globalThis.fetch = real;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("hub: stopped during a round (updated, uninstalled), it tells no one and asks nothing more", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hd2-"));
  const real = globalThis.fetch;
  let asked = 0;
  let answer!: () => void;
  const held = new Promise<void>((r) => (answer = r));
  globalThis.fetch = (async (url: string | URL) => {
    asked++;
    await held;
    const u = String(url);
    return new Response(JSON.stringify(u.endsWith("/WarID") ? { id: 801 } : u.endsWith("/WarInfo") ? { planetInfos: [] } : u.endsWith("/Status") ? status() : []), { status: 200 });
  }) as typeof fetch;
  const events: unknown[] = [];
  try {
    const m = createDiverLinkModule();
    // Someone looks: the first round starts, and waits for the game's servers.
    await m.start!({ log: silentLogger, dir, broadcast: (_e, p) => events.push(p), clientCount: () => 1 });
    assert.equal(asked, 1);
    const round = m.handle("refresh", {});
    m.stop?.();
    answer();
    await round;
    const after = asked;
    assert.deepEqual(events, [], "the round that ended after the stop tells no one");
    // No next round planned (it would come a minute later), and a screen that connects starts none.
    m.onClientsChanged?.(1);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(asked, after);
  } finally {
    globalThis.fetch = real;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
