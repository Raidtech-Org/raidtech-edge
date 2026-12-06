// FlareSync: what ARC Tracker's own PC app keeps on this PC (%APPDATA%\ARC Tracker\arctracker-local.sqlite), for what
// the API does not give: the real level, the items tracked in the overlay, the quests it saw in progress, the
// Research Station's states, its raid totals. Read-only: the file is opened read-only and closed at once, only the
// tables below are read (never its sign-in tokens), and nothing is ever written. The format is ARC Tracker's own and
// undocumented: every table and field is optional, and a file we cannot read leaves FlareSync on the API alone.
import fs from "node:fs";
import path from "node:path";
import type { LocalData, LocalQuest, LocalRaids } from "./types.ts";

export type { LocalData, LocalQuest, LocalRaids };

export const defaultLocalDb = () =>
  process.env.APPDATA ? path.join(process.env.APPDATA, "ARC Tracker", "arctracker-local.sqlite") : undefined;

/** The file's and its write-ahead log's latest change (ms), or undefined when there is no file. */
export function localStamp(file: string): number | undefined {
  let best: number | undefined;
  for (const f of [file, `${file}-wal`]) {
    try {
      const t = fs.statSync(f).mtimeMs;
      if (best === undefined || t > best) best = t;
    } catch {
      // no such file
    }
  }
  return best;
}

type Row = Record<string, unknown>;
interface Db { prepare(sql: string): { all(...a: unknown[]): Row[]; get(...a: unknown[]): Row | undefined }; close(): void }
type Sqlite = { DatabaseSync: new (file: string, opts: { readOnly: boolean; timeout?: number }) => Db };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "bigint" ? Number(v) : undefined);
const json = (v: unknown): unknown => {
  if (typeof v !== "string") return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
};
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

/** Reads it; undefined when there is no file, no SQLite in this Node, or nothing readable. `warn` tells what failed. */
export function readLocal(file: string | undefined, warn: (m: string) => void = () => {}): LocalData | undefined {
  if (!file) return undefined;
  const at = localStamp(file);
  if (at === undefined || !fs.existsSync(file)) return undefined;
  const sqlite = (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule?.("node:sqlite") as Sqlite | undefined;
  if (!sqlite?.DatabaseSync) {
    warn("ARC Tracker's local data: this Node has no SQLite");
    return undefined;
  }
  let db: Db;
  try {
    db = new sqlite.DatabaseSync(file, { readOnly: true, timeout: 2000 });
  } catch (err) {
    warn(`ARC Tracker's local data not opened: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
  const rows = (name: string, sql: string, ...args: unknown[]): Row[] => {
    try {
      return db.prepare(sql).all(...args);
    } catch (err) {
      warn(`ARC Tracker's local data, ${name}: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  };
  const out: LocalData = { at, tracked: [], quests: new Map(), research: new Map(), blueprints: new Map() };
  try {
    // The account as ARC Tracker merges it (the game's own data through ARC Tracker Link, and what its overlay saw).
    for (const r of rows("account", "select kind, key, record from account_records where kind in ('player', 'quest', 'research', 'blueprint')")) {
      const key = typeof r.key === "string" ? r.key : undefined;
      const value = obj(json(r.record))?.value;
      if (!key) continue;
      switch (r.kind) {
        case "player": {
          const level = num(obj(value)?.level);
          if (level !== undefined && level > 0) out.level = level;
          break;
        }
        case "quest": {
          const v = obj(value);
          if (typeof v?.state !== "string") break;
          const q: LocalQuest = { state: v.state };
          const done = num(v.done);
          const total = num(v.total);
          if (done !== undefined) q.done = done;
          if (total !== undefined) q.total = total;
          out.quests.set(key, q);
          break;
        }
        case "research": {
          const n = num(value);
          if (n !== undefined) out.research.set(key, n);
          break;
        }
        case "blueprint":
          if (typeof value === "boolean") out.blueprints.set(key, value);
          break;
      }
    }
    if (out.level === undefined) {
      const p = rows("player", "select level from player where id = 1")[0];
      const level = num(p?.level);
      if (level !== undefined && level > 0) out.level = level;
    }
    for (const r of rows("tracking", "select json from tracking_items where removed_at is null")) {
      const t = obj(json(r.json));
      const target = obj(t?.target);
      if (target?.kind !== "item" || typeof target.id !== "string" || t?.removedAt || t?.pausedAt) continue;
      const amount = num(t?.amount);
      out.tracked.push(amount !== undefined && amount > 0 ? { itemId: target.id, amount } : { itemId: target.id });
    }
    // The raid totals its overlay shows (only the cached summary: never the sign-in data kept beside it).
    const stats = obj(json(rows("raids", "select json from companion_cache where key = 'raids_stats'")[0]?.json));
    const totals = obj(stats?.totals);
    const count = num(totals?.raids);
    if (totals && count !== undefined) {
      const raids: LocalRaids = { count, perMap: {} };
      const set = (k: keyof LocalRaids, v: unknown) => {
        const n = num(v);
        if (n !== undefined) (raids as unknown as Record<string, number>)[k] = n;
      };
      set("profit", totals.profit);
      set("profitRaids", totals.profitRaids);
      set("value", totals.valueOut);
      set("valueRaids", totals.valueRaids);
      set("xp", totals.xp);
      for (const m of Array.isArray(stats?.maps) ? stats.maps : []) {
        const o = obj(m);
        const n = num(o?.raids);
        if (o && n !== undefined) raids.perMap[typeof o.mapId === "string" && o.mapId ? o.mapId : "unknown"] = n;
      }
      out.raids = raids;
    }
  } finally {
    db.close();
  }
  const any = out.level !== undefined || out.tracked.length || out.quests.size || out.research.size || out.raids;
  return any ? out : undefined;
}
