// The made-up library for the EdgeStart demo: names, palettes and motifs (original art, drawn in gen-art.mjs).
const DAY = 86_400_000;
export const GAMES = [
  { key: "ember", name: "Ember Tide", src: "steam", motif: "sun", c: ["#2a0f3d", "#ff6b3d", "#ffd36b"], played: 0.1, min: 3720, fav: true },
  { key: "glass", name: "Glasswing Rally", src: "steam", motif: "road", c: ["#0b1033", "#ff3dbb", "#41e8ff"], played: 1, min: 1490 },
  { key: "orbit", name: "Hollow Orbit", src: "steam", motif: "planet", c: ["#050b1f", "#3a6bff", "#c8d8ff"], played: 2, min: 2210, fav: true },
  { key: "paper", name: "Paper Comets", src: "gog", motif: "comets", c: ["#f3e7cf", "#e2583e", "#1d3b58"], ink: "#1d3b58", played: 4, min: 640 },
  { key: "lantern", name: "Lantern Courier", src: "steam", motif: "forest", c: ["#06140f", "#1f6b4a", "#ffc861"], played: 6, min: 905 },
  { key: "carto", name: "Neon Cartographer", src: "battlenet", motif: "city", c: ["#0a0820", "#7b3dff", "#ff9d2e"], played: 9, min: 1830 },
  { key: "harbor", name: "Quiet Harbor", src: "ubisoft", motif: "waves", c: ["#0d2238", "#2f8fb3", "#f2e6c9"], played: 13, min: 420 },
  { key: "derby", name: "Skyforge Derby", src: "steam", motif: "peaks", c: ["#1b2a4a", "#8fb7e8", "#ffffff"], played: 20, min: 310, update: true },
  { key: "bloom", name: "Iron Bloom", src: "ea", motif: "bloom", c: ["#1a0b12", "#c2304f", "#ffb3a7"], played: 27, min: 1120 },
  { key: "kitchen", name: "Starfall Kitchen", src: "xbox", motif: "stars", c: ["#20143a", "#ff8a5c", "#ffe08a"], played: 34, min: 260 },
  { key: "ferry", name: "Pixel Ferry", src: "steam", motif: "pixels", c: ["#103a4a", "#36c2a6", "#ffe66b"], played: 45, min: 150 },
  { key: "rhyme", name: "Rust & Rhyme", src: "steam", motif: "gears", c: ["#24140b", "#b5652d", "#f2c48d"], played: 60, min: 980 },
  { key: "cobalt", name: "Cobalt Drift", src: "riot", motif: "rings", c: ["#04121f", "#1e7bd8", "#9ff0ff"], played: 75, min: 560 },
  { key: "owl", name: "Owl Station", src: "epic", motif: "moon", c: ["#0f1626", "#4b5d8a", "#f5e9c8"], played: 95, min: 75 },
  { key: "moss", name: "Moss & Meteor", src: "steam", motif: "meteor", c: ["#0e1a10", "#5b8f3a", "#ff7a3d"] },
  { key: "tiny", name: "Tiny Lighthouse", src: "epic", motif: "lighthouse", c: ["#14243a", "#e8534a", "#fff4d6"] },
];
export const lastPlayed = (g, now) => (g.played === undefined ? undefined : now - g.played * DAY - 3_600_000);
