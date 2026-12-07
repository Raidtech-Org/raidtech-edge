// Demo only: the real FlareSync hub with a made-up ArcTracker account (public data stays the live one).
const fs = require("node:fs"), path = require("node:path");
const real = require("./hub-real.js");
// public.json is the real hub's cache of the live public data: the made-up account is built once it is there.
const PUB = path.join(__dirname, "../../modules-data/flaresync/public.json");
const env = (data) => new Response(JSON.stringify({ data, meta: { requestId: "demo" } }), { headers: { "content-type": "application/json" } });
const now = Date.now();
const synced = new Date(now - 4 * 60000).toISOString();
function build(pub) {
// Quests: done in chain order up to 95, the next ones open.
const done = new Set();
for (let grew = true; grew && done.size < 95; ) {
  grew = false;
  for (const q of pub.quests) if (!done.has(q.id) && done.size < 95 && (q.previous ?? []).every((p) => done.has(p))) { done.add(q.id); grew = true; }
}
const MAPS = [["dam-battleground", "Dam Battlegrounds"], ["the-spaceport", "Spaceport"], ["buried-city", "Buried City"], ["blue-gate", "Blue Gate"], ["stella-montis", "Stella Montis"], ["riven-tides", "Riven Tides"], ["pendola-pass", "Pendola Pass"]];
const LOOT = ["arc_alloy", "mechanical_components", "rocketeer_driver", "fabric", "battery", "sensors", "advanced_electrical_components", "wasp_driver", "rusted_gear", "durable_cloth"];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rounds = Array.from({ length: 48 }, (_, i) => {
  const [map, mapName] = MAPS[Math.floor(rnd() * MAPS.length)];
  const died = rnd() < 0.3, inV = Math.round(2000 + rnd() * 9000), outV = died ? 0 : Math.round(6000 + rnd() * 42000);
  return {
    id: `r${i}`, roundId: `round-${i}`, map, mapName, outcome: died ? "died" : "extracted", durationMs: Math.round((9 + rnd() * 21) * 60000),
    valueBroughtIn: inV, valueExtracted: outV, netValue: outV - inV, kills: Math.floor(rnd() * 9), arcKills: Math.floor(rnd() * 7), playerKills: Math.floor(rnd() * 3), playerDowns: 0,
    damage: Math.round(rnd() * 3000), score: Math.round(800 + rnd() * 5200), isLegacy: false,
    roundEndedAt: new Date(now - (i * 2.6 + 0.4) * 3600e3).toISOString(), roundEndedAtPrecision: "halfhour", seasonNumber: 1, syncedAt: synced,
    lootedItems: { items: LOOT.filter(() => rnd() < 0.45).map((itemId) => ({ itemId, quantity: 1 + Math.floor(rnd() * 4) })), totalValue: outV, status: "done" },
  };
});
const stash = [
  ["anvil_ii", 1], ["kettle_iii", 1], ["ferro_ii", 1], ["stitcher_i", 2], ["rattler_ii", 1], ["hairpin_i", 1],
  ["mechanical_components", 24], ["simple_gun_parts", 14], ["medium_gun_parts", 6], ["heavy_gun_parts", 3], ["advanced_mechanical_components", 4],
  ["metal_parts", 180], ["plastic_parts", 95], ["rubber_parts", 70], ["fabric", 44], ["chemicals", 60], ["steel_spring", 18],
  ["arc_alloy", 9], ["arc_powercell", 6], ["arc_circuitry", 2], ["duct_tape", 8], ["wires", 22], ["electrical_components", 9], ["battery", 7],
  ["advanced_electrical_components", 3], ["sensors", 4], ["rocketeer_driver", 2], ["wasp_driver", 3], ["bastion_cell", 1],
  ["oil", 9], ["light_ammo", 140], ["medium_ammo", 90], ["heavy_ammo", 40], ["bandage", 8], ["shield_recharger", 4],
].map(([itemId, quantity]) => ({ itemId, quantity, category: /_(i|ii|iii|iv)$/.test(itemId) ? 1 : /_ammo$/.test(itemId) ? 2 : /bandage|recharger/.test(itemId) ? 3 : /driver|_cell$/.test(itemId) ? 5 : 4 }));
const CAT_KEYS = { 1: "weapons", 2: "ammunition", 3: "quickUse", 4: "craftingMaterials", 5: "misc" };
const itemsArr = Array.isArray(pub.items) ? pub.items : Object.values(pub.items);
const valueOf = (id) => { const it = itemsArr.find((x) => x.id === id); return it?.value ?? 0; };
const categories = Object.entries(CAT_KEYS).map(([n, key]) => {
  const mine = stash.filter((s) => s.category === Number(n));
  return { category: Number(n), key, stacks: mine.length, value: mine.reduce((t, s) => t + valueOf(s.itemId) * s.quantity, 0) };
});
const USER = {
  "/api/v2/user/profile": { username: "Voyager", playerLevel: 42 },
  "/api/v2/user/stash": { syncedAt: synced, value: 612400, slots: { used: 231, max: 280 }, categories, items: stash },
  "/api/v2/user/loadout": { syncedAt: synced, loadout: { weapon1: { itemId: "rattler_ii", quantity: 1 }, weapon2: { itemId: "kettle_iii", quantity: 1 }, backpack: [{ itemId: "bandage", quantity: 3 }, { itemId: "shield_recharger", quantity: 2 }] } },
  "/api/v2/user/quests": { quests: pub.quests.map((q) => ({ id: q.id, name: q.name.en, trader: q.trader, completed: done.has(q.id) })) },
  "/api/v2/user/hideout": { modules: [["weapon_bench", 3], ["equipment_bench", 2], ["med_station", 2], ["refiner", 2], ["utility_bench", 2], ["explosives_bench", 1], ["scrappy", 4], ["stash", 7], ["research_station", 2]].map(([id, currentLevel]) => ({ id, currentLevel })) },
  "/api/v2/user/projects": { projects: pub.projects.slice(0, 4).map((pr, k) => ({
    id: pr.id, completedPhases: k === 0 ? 2 : 0, totalPhases: pr.phases.length,
    phases: pr.phases.map((ph, i) => ({ phase: ph.phase, completed: k === 0 && i < 2, requirements: ph.requirements.map((r, j) => ({ itemId: r.itemId, required: r.qty, submitted: k === 0 && i === 2 && j === 0 ? Math.floor(r.qty / 2) : 0 })) })),
  })) },
  "/api/v2/user/blueprints": { blueprints: [] },
};
return { USER, rounds };
}
let made = null;
async function account() {
  for (let i = 0; !made && i < 120; i++) {
    try { made = build(JSON.parse(fs.readFileSync(PUB, "utf8"))); } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  return made;
}
async function fakeFetch(url, init) {
  const u = new URL(url);
  if (u.pathname.startsWith("/api/v2/user/")) var { USER, rounds } = await account();
  if (u.pathname === "/api/v2/user/rounds") {
    const limit = Number(u.searchParams.get("limit") ?? 50), offset = Number(u.searchParams.get("offset") ?? 0);
    return env({ syncedAt: synced, rounds: rounds.slice(offset, offset + limit), pagination: { total: rounds.length, limit, offset } });
  }
  if (u.pathname.startsWith("/api/v2/user/")) return env(USER[u.pathname] ?? null);
  return fetch(url, init);
}
module.exports = { default: () => real.default({ fetch: fakeFetch, localDb: null, watch: false }) };
