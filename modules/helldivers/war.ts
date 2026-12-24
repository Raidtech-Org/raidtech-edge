// DiverLink's reading of the Galactic War, without I/O (tested from apps/hub/test): the game's raw answers in, what
// the Edge shows out (fronts, Major Order, dispatches) and what just happened (alerts).
//
// The game counts time in seconds since the war began ("war time"): every time it sends (an event's end, a dispatch)
// is turned into the local clock with the status's own `time`, read at the same moment (`epoch`: local ms at war time 0).
import type { Faction, HdAlert, HdDispatch, HdFront, HdOrder, HdTask } from "./types.ts";

export type Lang = "en" | "fr";
export type Names = Record<string, [string, string, string]>;

export interface RawPlanetStatus {
  index: number;
  owner: number;
  health: number;
  regenPerSecond: number;
  players: number;
}
export interface RawCampaign {
  id: number;
  planetIndex: number;
  type: number;
  race: number;
}
export interface RawEvent {
  id: number;
  planetIndex: number;
  eventType: number;
  race: number;
  health: number;
  maxHealth: number;
  expireTime: number;
  campaignId: number;
}
export interface RawStatus {
  warId: number;
  time: number;
  planetStatus: RawPlanetStatus[];
  campaigns: RawCampaign[];
  planetEvents: RawEvent[];
}
export interface RawInfo {
  planetInfos: { index: number; maxHealth: number; sector: number }[];
}
export interface RawAssignment {
  id32: number;
  progress: number[];
  expiresIn: number;
  setting: {
    overrideTitle?: string;
    overrideBrief?: string;
    taskDescription?: string;
    tasks: { type: number; values: number[]; valueTypes: number[] }[];
    reward?: { type: number; amount: number };
  };
}
export interface RawNews {
  id: number;
  published: number;
  message: string;
}

const tr = (lang: Lang, en: string, fr: string) => (lang === "fr" ? fr : en);

export const planetName = (names: Names, index: number, lang: Lang) =>
  names[index]?.[lang === "fr" ? 1 : 0] ?? tr(lang, `Planet ${index}`, `Planète ${index}`);

const isFaction = (n: number): n is Faction => n === 1 || n === 2 || n === 3 || n === 4;

/** Plural name of an enemy, as the game says it. */
export function factionName(f: number, lang: Lang, plural = true): string {
  switch (f) {
    case 1:
      return tr(lang, "Super Earth", "Super-Terre");
    case 2:
      return plural ? tr(lang, "Terminids", "Terminides") : tr(lang, "Terminid", "Terminide");
    case 3:
      return plural ? tr(lang, "Automatons", "Automates") : tr(lang, "Automaton", "Automate");
    case 4:
      return plural ? tr(lang, "Illuminate", "Illuminés") : tr(lang, "Illuminate", "Illuminé");
    default:
      return tr(lang, "enemies", "ennemis");
  }
}

/** The planets a Major Order names. */
export const orderPlanets = (a: RawAssignment | undefined): number[] =>
  (a?.setting.tasks ?? []).flatMap((t) => {
    const i = t.valueTypes.indexOf(12);
    return i >= 0 && t.values[i]! > 0 ? [t.values[i]!] : [];
  });

/** The Major Order in the Edge's words. `fetchedAt`: when the assignment was read (its `expiresIn` counts from then). */
export function readOrder(a: RawAssignment | undefined, fetchedAt: number, names: Names, lang: Lang): HdOrder | null {
  if (!a?.setting) return null;
  const tasks: HdTask[] = a.setting.tasks.map((t, i) => {
    const val = (type: number) => {
      const k = t.valueTypes.indexOf(type);
      return k >= 0 ? t.values[k] : undefined;
    };
    const planet = val(12) || undefined; // 0 is "any planet" (and Super Earth is never a task)
    const goal = val(3) ?? 1;
    const race = val(1) ?? 0;
    const progress = a.progress[i] ?? 0;
    const where = planet !== undefined ? planetName(names, planet, lang) : undefined;
    const foe = race ? factionName(race, lang) : tr(lang, "enemies", "ennemis");
    let label: string;
    switch (t.type) {
      case 2:
        label = where ? tr(lang, `Extract on ${where}`, `S'extraire sur ${where}`) : tr(lang, "Extract", "S'extraire");
        break;
      case 3:
        label = tr(lang, `Kill ${foe}`, `Éliminer des ${foe}`);
        break;
      case 7:
        label = race ? tr(lang, `Complete missions against ${foe}`, `Réussir des missions contre les ${foe}`) : tr(lang, "Complete missions", "Réussir des missions");
        break;
      case 9:
        label = race ? tr(lang, `Complete operations against ${foe}`, `Réussir des opérations contre les ${foe}`) : tr(lang, "Complete operations", "Réussir des opérations");
        break;
      case 11:
        label = where ? tr(lang, `Liberate ${where}`, `Libérer ${where}`) : tr(lang, "Liberate planets", "Libérer des planètes");
        break;
      case 12:
        label = where ? tr(lang, `Defend ${where}`, `Défendre ${where}`) : tr(lang, "Defend planets", "Défendre des planètes");
        break;
      case 13:
        label = where ? tr(lang, `Hold ${where}`, `Tenir ${where}`) : tr(lang, "Hold planets", "Tenir des planètes");
        break;
      case 15:
        label = tr(lang, "Expand the front", "Étendre le front");
        break;
      default:
        label = tr(lang, `Objective ${i + 1}`, `Objectif ${i + 1}`);
    }
    // A planet to take or hold is done or not; a count shows how far.
    const counted = goal > 1;
    return { type: t.type, label, planet, goal: counted ? goal : undefined, progress, done: progress >= goal };
  });
  const title = (a.setting.overrideTitle || tr(lang, "Major Order", "Ordre prioritaire")).trim();
  return {
    id: a.id32,
    title: title.charAt(0).toUpperCase() + title.slice(1).toLowerCase(),
    brief: (a.setting.overrideBrief || a.setting.taskDescription || "").trim(),
    tasks,
    endsAt: fetchedAt + a.expiresIn * 1000,
    medals: a.setting.reward?.type === 1 ? a.setting.reward.amount : undefined,
  };
}

/** The planets fought over now: defenses first, then the order's, then the busiest. */
export function readFronts(s: RawStatus, info: RawInfo | undefined, epoch: number, names: Names, lang: Lang, inOrder: number[]): HdFront[] {
  const status = new Map(s.planetStatus.map((p) => [p.index, p]));
  const maxHealth = new Map((info?.planetInfos ?? []).map((p) => [p.index, p.maxHealth]));
  const fronts: HdFront[] = [];
  for (const c of s.campaigns) {
    const p = status.get(c.planetIndex);
    if (!p) continue;
    const ev = s.planetEvents.find((e) => e.planetIndex === c.planetIndex);
    const max = maxHealth.get(c.planetIndex) || 1_000_000;
    const enemy = ev ? ev.race : p.owner !== 1 ? p.owner : c.race;
    fronts.push({
      index: c.planetIndex,
      name: planetName(names, c.planetIndex, lang),
      sector: names[c.planetIndex]?.[2] ?? "",
      kind: ev ? "defense" : "liberation",
      enemy: isFaction(enemy) ? enemy : 2,
      progress: clamp01(ev ? 1 - ev.health / (ev.maxHealth || 1) : 1 - p.health / max),
      regen: ev ? 0 : (p.regenPerSecond * 3600) / max,
      players: p.players,
      endsAt: ev ? epoch + ev.expireTime * 1000 : undefined,
      inOrder: inOrder.includes(c.planetIndex),
    });
  }
  const rank = (f: HdFront) => (f.inOrder ? 0 : 2) + (f.kind === "defense" ? 0 : 1);
  return fronts.sort((a, b) => rank(a) - rank(b) || b.players - a.players);
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);

/** The newest dispatches first, empty ones dropped. */
export const readNews = (news: RawNews[] | undefined, epoch: number, max = 8): HdDispatch[] =>
  (news ?? [])
    .filter((n) => typeof n.message === "string" && n.message.trim())
    .sort((a, b) => b.published - a.published)
    .slice(0, max)
    .map((n) => ({ id: n.id, at: epoch + n.published * 1000, text: n.message.trim() }));

/** What was going on at the last look, to tell what changed since. Kept on disk: a restart is not news. */
export interface Known {
  order?: number;
  /** Defense event id -> planet. */
  defenses: Record<string, number>;
  /** Planets being liberated (no defense on them). */
  liberations: number[];
}

/**
 * What happened between two looks at the war: a new Major Order, a defense starting, a defense won or lost, a planet
 * liberated. With no earlier look (`before` undefined), nothing is news.
 */
export function diff(before: Known | undefined, s: RawStatus, order: RawAssignment | undefined, names: Names, lang: Lang, now: number): { alerts: HdAlert[]; known: Known } {
  const known: Known = {
    order: order?.id32,
    defenses: Object.fromEntries(s.planetEvents.map((e) => [String(e.id), e.planetIndex])),
    liberations: s.campaigns.filter((c) => !s.planetEvents.some((e) => e.planetIndex === c.planetIndex)).map((c) => c.planetIndex),
  };
  if (!before) return { alerts: [], known };
  const owner = new Map(s.planetStatus.map((p) => [p.index, p.owner]));
  const alerts: HdAlert[] = [];
  const name = (i: number) => planetName(names, i, lang);
  if (order && order.id32 !== before.order) {
    // Its first objective says what it is about ("Hold Tarsh (+2)").
    const tasks = readOrder(order, now, names, lang)?.tasks ?? [];
    const title = tasks.length ? `${tasks[0]!.label}${tasks.length > 1 ? ` (+${tasks.length - 1})` : ""}` : tr(lang, "Major Order", "Ordre prioritaire");
    alerts.push({ id: `order-${order.id32}`, at: now, kind: "order", title });
  }
  for (const e of s.planetEvents)
    if (!(String(e.id) in before.defenses))
      alerts.push({ id: `defense-${e.id}`, at: now, kind: "defense", title: name(e.planetIndex), planet: e.planetIndex, enemy: isFaction(e.race) ? e.race : undefined });
  for (const [id, planet] of Object.entries(before.defenses)) {
    if (id in known.defenses) continue;
    const held = owner.get(planet) === 1;
    alerts.push({ id: `${held ? "held" : "lost"}-${id}`, at: now, kind: held ? "held" : "lost", title: name(planet), planet });
  }
  for (const planet of before.liberations)
    if (!known.liberations.includes(planet) && !Object.values(known.defenses).includes(planet) && owner.get(planet) === 1)
      alerts.push({ id: `liberated-${planet}-${Math.floor(now / 60_000)}`, at: now, kind: "liberated", title: name(planet), planet });
  return { alerts, known };
}
