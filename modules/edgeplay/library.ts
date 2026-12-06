import { VIEW_IDS, type Game, type GameView, type Running, type SortBy, type ViewId } from "./types.ts";

export interface Saved {
  favorites: Record<string, boolean>; // overrides, win over Steam's lists
  hidden: Record<string, boolean>;
  sort: SortBy; // default "recent"
  view: ViewId; // default "featured"
  animations: boolean; // default true
  consoleKeys: boolean; // buttons drawn as console keys; default false (clean outline)
  sessions: Record<string, { lastPlayed: number; playtimeMin: number }>;
  current?: Running; // session in progress (survives a hub restart)
}

const DAY_MS = 86_400_000;
const SORTS: SortBy[] = ["recent", "playtime", "name"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseFlags(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (typeof v === "boolean") out[k] = v;
  return out;
}

/** Anything invalid falls back to defaults. */
export function parseSaved(raw: unknown): Saved {
  const saved: Saved = { favorites: {}, hidden: {}, sort: "recent", view: "featured", animations: true, consoleKeys: false, sessions: {} };
  if (!isObj(raw)) return saved;
  saved.favorites = parseFlags(raw.favorites);
  saved.hidden = parseFlags(raw.hidden);
  if (SORTS.includes(raw.sort as SortBy)) saved.sort = raw.sort as SortBy;
  if (VIEW_IDS.includes(raw.view as ViewId)) saved.view = raw.view as ViewId;
  if (typeof raw.animations === "boolean") saved.animations = raw.animations;
  if (typeof raw.consoleKeys === "boolean") saved.consoleKeys = raw.consoleKeys;
  if (isObj(raw.sessions)) {
    for (const [id, s] of Object.entries(raw.sessions)) {
      if (isObj(s) && isNum(s.lastPlayed) && isNum(s.playtimeMin)) {
        saved.sessions[id] = { lastPlayed: s.lastPlayed, playtimeMin: s.playtimeMin };
      }
    }
  }
  if (isObj(raw.current) && typeof raw.current.id === "string" && isNum(raw.current.since)) {
    saved.current = { id: raw.current.id, since: raw.current.since };
  }
  return saved;
}

/** Hidden on the Edge: our override wins, else Steam's hidden list, and tools are hidden by default. */
export const isHidden = (g: Game, saved: Saved): boolean => saved.hidden[g.id] ?? (g.steamHidden || g.tool || false);

export function toViews(games: Game[], saved: Saved, artUrl: (file: string) => string | undefined): GameView[] {
  return games.map((g) => {
    const session = saved.sessions[g.id];
    const lastPlayed = Math.max(g.lastPlayed ?? 0, session?.lastPlayed ?? 0) || undefined;
    const view: GameView = {
      id: g.id,
      source: g.source,
      name: g.name,
      sizeOnDisk: g.sizeOnDisk,
      lastPlayed,
      playtimeMin: g.playtimeMin ?? session?.playtimeMin,
      updatePending: g.updatePending,
      favorite: saved.favorites[g.id] ?? g.steamFavorite ?? false,
      hidden: isHidden(g, saved),
    };
    if (g.art.cover) view.cover = artUrl(g.art.cover);
    if (g.art.hero) view.hero = artUrl(g.art.hero);
    if (g.art.logo) view.logo = artUrl(g.art.logo);
    if (g.art.header) view.header = artUrl(g.art.header);
    return view;
  });
}

const byName = (a: GameView, b: GameView) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function sortGames(list: GameView[], by: SortBy, runningId?: string): GameView[] {
  const order = (a: GameView, b: GameView): number => {
    if (by === "name") return byName(a, b);
    if (by === "playtime") return (b.playtimeMin ?? 0) - (a.playtimeMin ?? 0) || byName(a, b);
    const la = a.lastPlayed ?? 0;
    const lb = b.lastPlayed ?? 0;
    return lb - la || byName(a, b); // never played (0) falls after, by name
  };
  return [...list].sort((a, b) => {
    const ra = a.id === runningId ? 0 : 1;
    const rb = b.id === runningId ? 0 : 1;
    return ra - rb || order(a, b);
  });
}

export function pickSurprise(
  list: GameView[],
  now: number,
  runningId?: string,
  rand: () => number = Math.random,
): string | undefined {
  const pool = list.filter((g) => !g.hidden && g.id !== runningId);
  if (pool.length === 0) return undefined;
  const weights = pool.map((g) =>
    g.lastPlayed === undefined ? 366 : 1 + Math.min(Math.max((now - g.lastPlayed) / DAY_MS, 0), 365),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  let target = rand() * total;
  for (let i = 0; i < pool.length; i++) {
    target -= weights[i]!;
    if (target < 0) return pool[i]!.id;
  }
  return pool[pool.length - 1]!.id;
}

/** Folds the poll's running game into the saved sessions. Never mutates its input. */
export function trackRunning(saved: Saved, runningId: string | null, now: number): { saved: Saved; changed: boolean } {
  const cur = saved.current;
  if (cur && cur.id === runningId) return { saved, changed: false };
  if (!cur && runningId === null) return { saved, changed: false };
  const next: Saved = { ...saved, sessions: { ...saved.sessions } };
  if (cur) {
    const minutes = Math.max(0, Math.round((now - cur.since) / 60000)); // a clock set back never removes playtime
    next.sessions[cur.id] = {
      lastPlayed: now,
      playtimeMin: (saved.sessions[cur.id]?.playtimeMin ?? 0) + minutes,
    };
    delete next.current;
  }
  if (runningId !== null) next.current = { id: runningId, since: now };
  return { saved: next, changed: true };
}
