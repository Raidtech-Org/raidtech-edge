// Demo stand-in for DiverLink's hub part: a made-up war (planets, order and dispatches that are not in the game),
// nothing asked to the game's servers.
// Driven by the recorder: GET /m/helldivers/demo/<order|defense|held|lost|liberated>.
"use strict";

const T0 = Date.now();
const HOUR = 3_600_000;
const P = ["Kestrel IV", "Hollow Meridian", "Ost Lantern", "Brine Fields", "Tamsin Reach", "Pell VII"];
const front = (index, sector, kind, enemy, progress, players, more) => ({ index, name: P[index], sector, kind, enemy, progress, regen: 0, players, inOrder: false, ...more });

let settings = { order: true, defense: true, results: true, onlyOrder: false };
let alerts = [];
let ctx;
const state = () => ({
  source: "arrowhead",
  fetchedAt: Date.now(),
  players: 61_204,
  order: {
    id: 7,
    title: "Major Order",
    brief: "Hold <i=1>Kestrel IV</i> and liberate <i=1>Hollow Meridian</i> before the enemy fleet reaches the Varro sector.",
    tasks: [
      { type: 13, label: "Hold Kestrel IV", planet: 0, progress: 1, done: true },
      { type: 11, label: "Liberate Hollow Meridian", planet: 1, progress: 0, done: false },
      { type: 3, label: "Kill Automatons", goal: 2_000_000, progress: 1_240_000, done: false },
    ],
    endsAt: T0 + 52 * HOUR,
    medals: 45,
  },
  fronts: [
    front(0, "Varro", "defense", 3, 0.62, 18_400, { endsAt: T0 + 9 * HOUR, inOrder: true }),
    front(1, "Varro", "liberation", 3, 0.41, 22_950, { regen: 0.021, inOrder: true }),
    front(2, "Calder", "defense", 2, 0.18, 3_310, { endsAt: T0 + 40 * 60_000 }),
    front(3, "Calder", "liberation", 2, 0.77, 9_020, { regen: 0.013 }),
    front(4, "Ulmo", "liberation", 4, 0.05, 4_870, { regen: 0.033 }),
    front(5, "Ulmo", "liberation", 2, 0, 650, { regen: 0.028 }),
  ],
  news: [
    { id: 3, at: T0 - HOUR, text: "<i=3>NEW MAJOR ORDER</i>\n\nHigh Command expects victory on <i=1>Kestrel IV</i>. The Varro sector must hold." },
    { id: 2, at: T0 - 20 * HOUR, text: "<i=3>BRINE FIELDS: THE TIDE TURNS</i>\n\nThree quarters of <i=1>Brine Fields</i> are back in friendly hands. The harvest may resume next week." },
    { id: 1, at: T0 - 50 * HOUR, text: "<i=3>SIGNAL FROM TAMSIN REACH</i>\n\nScouts report movement at <i=1>Tamsin Reach</i>. Citizens are asked to stay calm and to keep their windows closed." },
  ],
  alerts,
  settings,
});
const push = () => ctx?.broadcast("state", state());
const ALERTS = {
  order: { kind: "order", title: "Hold Kestrel IV (+2)" },
  defense: { kind: "defense", title: P[0], planet: 0, enemy: 3 },
  held: { kind: "held", title: P[0], planet: 0, enemy: 3 },
  lost: { kind: "lost", title: P[2], planet: 2, enemy: 2 },
  liberated: { kind: "liberated", title: P[3], planet: 3, enemy: 2 },
};

module.exports = {
  info: { id: "helldivers", name: "DiverLink", version: "1.0.0" },
  start(c) {
    ctx = c;
  },
  async handle(action, payload) {
    if (action === "settings") {
      settings = { ...settings, ...payload };
      push();
    }
    return state();
  },
  http(sub, _req, res) {
    const m = /^\/demo\/(\w+)$/.exec(sub);
    if (!m || !ALERTS[m[1]]) return false;
    alerts = [...alerts, { id: `demo-${Date.now()}`, at: Date.now(), ...ALERTS[m[1]] }];
    push();
    res.end("ok");
    return true;
  },
};
