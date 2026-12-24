// Demo stand-in for AppSwap's hub part: made-up apps and icons, no window read, listed or moved.
// The states are set from the recorder: GET /m/appswap/demo/<list|placed|limited|empty|icue|dropped|under>.
// "send" answers like the real one, a moment later; "back" and "show" too.
"use strict";

const tile = (color, shape) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${color}"/>${shape}</svg>`;
const icons = {
  notes: tile("#f2b84b", '<path d="M18 16h28v32H18z" fill="#fff"/><path d="M23 24h18M23 31h18M23 38h11" stroke="#b9821b" stroke-width="3"/>'),
  radio: tile("#d9467a", '<circle cx="32" cy="32" r="14" fill="none" stroke="#fff" stroke-width="5"/><circle cx="32" cy="32" r="4" fill="#fff"/>'),
  atlas: tile("#3e7be0", '<path d="M32 14l14 34-14-8-14 8z" fill="#fff"/>'),
  board: tile("#45a866", '<path d="M16 18h10v28H16zM28 18h10v18H28zM40 18h8v24h-8z" fill="#fff"/>'),
  terminal: tile("#2b303b", '<path d="M18 22l10 10-10 10M32 42h14" fill="none" stroke="#fff" stroke-width="5"/>'),
};
const apps = [
  { id: "1", app: "Atlas", title: "Night drive, 42 min left - Atlas", icon: "atlas" },
  { id: "2", app: "Paper Notes", title: "Shopping list - Paper Notes", icon: "notes" },
  { id: "3", app: "Wave Radio", title: "Late session, live from Lisbon", icon: "radio" },
  { id: "4", app: "Sprint Board", title: "Launch week: 12 cards left to sort before Friday evening", icon: "board" },
  { id: "5", app: "Terminal", title: "build --watch", icon: "terminal", minimized: true },
  { id: "6", app: "Fan Control", title: "Fan Control", elevated: true },
].map((a) => ({ ...a, ...(a.icon ? { icon: `/m/appswap/icon/${a.icon}.svg` } : {}) }));
const on = (id, more) => ({ ...apps.find((a) => a.id === id), filled: true, width: 2560, height: 720, ...more });

const base = { available: true, drop: true, showing: false };
const states = {
  list: base,
  placed: { ...base, window: on("1") },
  limited: { ...base, window: on("2", { filled: false, width: 1600, height: 720 }) },
  dropped: { ...base, window: on("3"), showing: true },
  empty: base,
  icue: { ...base, available: false },
};
let state = base;
let empty = false;
let ctx;
const set = (s) => {
  state = s;
  ctx?.broadcast("state", state);
  return state;
};

module.exports = {
  info: { id: "appswap", name: "AppSwap", version: "1.0.0" },
  start(c) {
    ctx = c;
  },
  async handle(action, p) {
    if (action === "list") return empty ? [] : apps.filter((a) => a.id !== state.window?.id);
    if (action === "set-drop") return set({ ...state, drop: p.on === true });
    if (action === "send") {
      await new Promise((r) => setTimeout(r, 700));
      if (apps.find((a) => a.id === p.id)?.elevated) throw new Error("This app runs as administrator: Windows does not let the hub move its window.");
      return set({ ...state, window: on(p.id), showing: true });
    }
    if (action === "show") return set({ ...state, showing: true });
    if (action === "back") return set({ ...state, window: undefined, showing: false });
    return state;
  },
  http(sub, _req, res) {
    const icon = /^\/icon\/(\w+)\.svg$/.exec(sub);
    if (icon && icons[icon[1]]) {
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      res.end(icons[icon[1]]);
      return true;
    }
    const m = /^\/demo\/(\w+)$/.exec(sub);
    if (!m || (!states[m[1]] && m[1] !== "under")) return false;
    empty = m[1] === "empty";
    if (m[1] === "under") set({ ...state, showing: false });
    else set(states[m[1]]);
    res.end("ok");
    return true;
  },
};