// Demo stand-in for CockpitSwap's hub part: a made-up install of Spooner Systems, nothing started, no window moved.
// The states are set from the recorder: GET /m/cockpitswap/demo/<ready|running|missing|floating|back>
// ("floating": on a hub too old to place its window).
// "swap" answers like the real one (a short start, then stepped aside) without touching any window.
"use strict";

const base = { screen: true, found: true, folder: "Spooner Systems", running: false, mode: "auto", aside: false, starting: false };
const states = {
  ready: base,
  running: { ...base, running: true },
  missing: { screen: true, found: false, running: false, aside: false, starting: false },
  floating: { ...base, mode: "window", canPlace: false },
  back: { ...base, running: true },
};
let state = base;
let ctx;
const set = (s) => {
  state = s;
  ctx?.broadcast("state", state);
};

module.exports = {
  info: { id: "cockpitswap", name: "CockpitSwap", version: "1.1.0" },
  start(c) {
    ctx = c;
  },
  async handle(action) {
    if (action === "swap") {
      set({ ...state, starting: !state.running });
      await new Promise((r) => setTimeout(r, state.running ? 200 : 1600));
      set({ ...state, running: true, starting: false, aside: true });
      return state;
    }
    return state;
  },
  http(sub, _req, res) {
    const m = /^\/demo\/(\w+)$/.exec(sub);
    if (!m || !states[m[1]]) return false;
    set(states[m[1]]);
    res.end("ok");
    return true;
  },
};
