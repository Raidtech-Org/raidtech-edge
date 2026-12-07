// EdgeStart's real hub code with a made-up library: original art, fake install folders, and a Play that launches
// nothing (the "game" just counts as running a moment later). GET /m/edgeplay/demo/stop ends it.
import fs from "node:fs";
import path from "node:path";
import { createEdgePlay } from "../../../.demo/wt/modules/edgeplay/hub.ts";
import type { Game } from "../../../.demo/wt/modules/edgeplay/types.ts";
import { GAMES, lastPlayed } from "./games.mjs";

declare const DEMO_DIR: string; // .demo/edgestart, set by build-demo.mjs
const HERE = DEMO_DIR;
const ART = path.join(HERE, "art");
const DIRS = path.join(HERE, "installs");

let running: string | null = null; // game id
const now = Date.now();
const library: Game[] = GAMES.map((g, i) => {
  const id = g.src === "steam" ? `steam:${4100 + i}` : `${g.src}:${g.key}`;
  const installDir = path.join(DIRS, g.key);
  fs.mkdirSync(installDir, { recursive: true });
  const art = (k: string) => path.join(ART, `${g.key}-${k}.png`);
  return {
    id,
    source: g.src,
    name: g.name,
    sizeOnDisk: Math.round((3 + ((i * 7919) % 90)) * 1.07e9),
    lastPlayed: lastPlayed(g, now),
    playtimeMin: g.min,
    updatePending: !!g.update,
    installDir,
    launch: `demo://${id}`,
    art: { cover: art("cover"), hero: art("hero"), logo: art("logo"), header: art("header") },
    steamFavorite: !!g.fav,
  } satisfies Game;
});
const dirOf = (id: string | null) => library.find((g) => g.id === id)?.installDir;

const mod = createEdgePlay({
  scan: async () => library,
  steamRunning: async () => (running?.startsWith("steam:") ? running.slice(6) : null),
  open: (uri) => {
    const id = uri.replace("demo://", "");
    setTimeout(() => (running = id), 1200);
  },
  watchDirs: () => [],
  front: {
    focus: async (m) => (m.dirs?.includes(dirOf(running) ?? "?") ? "focused" : "closed"),
    running: async (dirs) => dirs.indexOf(dirOf(running) ?? "?"),
    warm() {},
    close() {},
  },
  raiser: { snap: async () => {}, raise: async () => {}, warm() {}, close() {} },
});

export default function create() {
  return {
    ...mod,
    async http(sub: string, req: any, res: any) {
      if (sub === "/demo/stop") {
        running = null;
        res.writeHead(200);
        res.end("ok");
        return true;
      }
      return mod.http!(sub, req, res);
    },
  };
}
