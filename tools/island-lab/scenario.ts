// What the island lab can set: every input that changes what the Edge Islands show (the Edges' states, the island
// settings, the styles worn, Lite mode, the view on screen, the orientation, the language). Shared by the control
// page (lab.tsx), the screen (screen.tsx) and the contact sheet (the CASES below). Keep it current: see README.md,
// "Keeping it current"; `node tools/island-lab/check.mjs` (in `pnpm docs:check`) fails when it lags behind.
import { STYLE_SLOTS } from "@raidtech/protocol";

/** An island style of the repository (cosmetics/<id>/manifest.json), read by build.mjs: a new one shows up by itself. */
export interface LabStyle {
  id: string;
  name: string;
  slot: string;
  conflicts: string[];
  version: string;
}
declare const __LAB_STYLES__: LabStyle[];
export const STYLES: LabStyle[] = typeof __LAB_STYLES__ !== "undefined" ? __LAB_STYLES__ : [];
export const SLOTS: readonly string[] = STYLE_SLOTS;

/** Two styles that cannot be worn together (a manifest's `conflicts`: an id, or `slot:<slot>`). */
const clash = (a: LabStyle, b: LabStyle) =>
  a.conflicts.includes(b.id) || b.conflicts.includes(a.id) || a.conflicts.includes(`slot:${b.slot}`) || b.conflicts.includes(`slot:${a.slot}`);

/** Every set of styles that can be worn: at most one per slot, none clashing. */
export function styleCombos(): Record<string, string>[] {
  let out: Record<string, string>[] = [{}];
  for (const slot of SLOTS) {
    const next: Record<string, string>[] = [];
    for (const c of out) {
      next.push({ ...c, [slot]: "" });
      for (const st of STYLES.filter((x) => x.slot === slot)) {
        const worn = Object.values(c).filter(Boolean).map((id) => STYLES.find((x) => x.id === id)!);
        if (!worn.some((w) => clash(w, st))) next.push({ ...c, [slot]: st.id });
      }
    }
    out = next;
  }
  return out;
}

/** The made-up "Test Edge": any IslandSpec a third-party Edge could give, built from controls. */
export interface TestEdge {
  on: boolean;
  priority: "call" | "alert" | "live" | "info";
  tone: "" | "ring" | "live" | "join" | "leave" | "danger";
  size: "compact" | "wide";
  leading: "none" | "faces" | "image" | "round" | "poster" | "ring" | "icon" | "icon-color" | "meters";
  title: boolean;
  subtitle: boolean;
  badge: number;
  timer: "" | "long" | "short";
  live: boolean;
  /** A time bar (ms), 0 for none. */
  progress: number;
  blur: boolean;
  backdrop: boolean;
  actions: "none" | "plain" | "pressed" | "danger" | "accept-pulse" | "hold" | "three";
  /** Its slim view: only the picture (a round pill), or the same as whole. */
  slim: "same" | "picture";
  game: boolean;
  notify: boolean;
}

export type DiscordMode = "off" | "call" | "ring" | "message" | "join" | "leave" | "friend" | "opened";
export type ArcMode = "off" | "raid" | "reminder";
export type FlareMode = "off" | "quest-step" | "quest-ready" | "station" | "raid";
export type PlayMode = "off" | "game";
/** DiverLink's pop-ups: what just happened in the war. */
export type DiverMode = "off" | "order" | "defense" | "held" | "lost" | "liberated";

/** EdgeFin: what plays on its player ("skip": an episode in its opening). */
export type FinMode = "off" | "film" | "skip" | "paused" | "music";

export type CaptuwuredMode = "off" | "clip" | "screenshot" | "failed";

export interface Scenario {
  lang: "en" | "fr";
  /** The view on screen: its own island is not shown (an add-on's notification still is). */
  active: "home" | "edges" | "media" | "discord" | "arc-raiders" | "edgeplay" | "helldivers" | "jellyfin" | "captuwured";
  orientation: "landscape" | "portrait";
  /** Pop-ups, captures and join / leave stay instead of going after 6 s / 5 s / 3.5 s. */
  hold: boolean;
  lite: boolean;
  islands: { enabled: boolean; animations: boolean; quietInGame: boolean; muted: string[] };
  /** Slot → the style worn in it ("" for none). */
  skins: Record<string, string>;
  discord: {
    mode: DiscordMode;
    /** People in the call, us included (1–8). */
    people: number;
    avatars: boolean;
    /** Who speaks: nobody, the first face, two faces, or someone hidden behind "+N". */
    speaking: "none" | "one" | "two" | "hidden";
    mute: boolean;
    deaf: boolean;
    /** Pop-ups waiting (1–3): the count after the title. */
    messages: number;
    mention: boolean;
    streamer: boolean;
    /** A long name or message, to see the text cut. */
    long: boolean;
  };
  arc: {
    mode: ArcMode;
    health: number;
    shield: number;
    /** "ok", "low" or "empty" magazine. */
    ammo: "ok" | "low" | "empty";
    downed: boolean;
    voice: "none" | "party" | "proximity" | "both";
    /** The reminder: before its start, or started. */
    started: boolean;
    condition: "Matriarch" | "Night Raid" | "Cold Snap" | "Electromagnetic Storm" | "Unknown";
  };
  flare: { mode: FlareMode };
  edgeplay: { mode: PlayMode; cover: boolean; hero: boolean; long: boolean };
  /** DiverLink: a pop-up (a long planet name to see the text cut). */
  diver: { mode: DiverMode; long: boolean };
  /** `here`: played on the Xeneon itself instead of a TV. */
  fin: { mode: FinMode; art: boolean; long: boolean; here: boolean };
  /** A clip or a screenshot just saved, or the reason why one was not. */
  captuwured: { mode: CaptuwuredMode; long: boolean };
  test: TestEdge;
  /** A made-up old-style Edge that draws its own pill (`Island`, no `useIsland`): shown after the bar. */
  legacy: boolean;
}

export const DEFAULT: Scenario = {
  lang: "en",
  active: "home",
  orientation: "landscape",
  hold: true,
  lite: false,
  islands: { enabled: true, animations: true, quietInGame: false, muted: [] },
  skins: Object.fromEntries(STYLE_SLOTS.map((slot) => [slot, ""])),
  discord: { mode: "call", people: 4, avatars: true, speaking: "one", mute: false, deaf: false, messages: 1, mention: false, streamer: false, long: false },
  arc: { mode: "off", health: 82, shield: 60, ammo: "ok", downed: false, voice: "none", started: false, condition: "Matriarch" },
  flare: { mode: "off" },
  edgeplay: { mode: "off", cover: true, hero: true, long: false },
  diver: { mode: "off", long: false },
  fin: { mode: "off", art: true, long: false, here: false },
  captuwured: { mode: "off", long: false },
  test: {
    on: false,
    priority: "info",
    tone: "",
    size: "compact",
    leading: "icon",
    title: true,
    subtitle: true,
    badge: 0,
    timer: "",
    live: false,
    progress: 0,
    blur: false,
    backdrop: false,
    actions: "plain",
    slim: "picture",
    game: false,
    notify: false,
  },
  legacy: false,
};

export const skinList = (s: Scenario) => SLOTS.map((slot) => s.skins[slot]).filter((x): x is string => !!x);

/** A scenario from a partial one (deep for each part). */
export function make(p: DeepPartial<Scenario> = {}): Scenario {
  const d = structuredClone(DEFAULT);
  for (const k of Object.keys(p) as (keyof Scenario)[]) {
    const v = p[k];
    if (v && typeof v === "object" && !Array.isArray(v)) Object.assign(d[k] as object, v);
    else if (v !== undefined) (d as unknown as Record<string, unknown>)[k] = v;
  }
  return d;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

export const encode = (s: Scenario) => encodeURIComponent(JSON.stringify(s));
export function decode(hash: string): Scenario {
  try {
    return make(JSON.parse(decodeURIComponent(hash.replace(/^#/, ""))));
  } catch {
    return make();
  }
}

// ---------- the contact sheet: every case, grouped ----------

export interface Case {
  label: string;
  s: Scenario;
  /** Drawn on the whole screen (the view, the dock): what is around the islands is part of the case. The others show
   *  the islands alone (screen.html?strip). */
  context?: boolean;
}
export interface Group {
  title: string;
  note: string;
  cases: Case[];
}

const off = { discord: { mode: "off" as const } };
const call = (d: DeepPartial<Scenario["discord"]> = {}) => ({ discord: { mode: "call" as const, ...d } });
const game = { edgeplay: { mode: "game" as const } };
const raid = (a: DeepPartial<Scenario["arc"]> = {}) => ({ arc: { mode: "raid" as const, ...a } });

const styleName = (k: Scenario["skins"]) => SLOTS.map((slot) => k[slot]).filter(Boolean).join(" + ") || "default";
const one = (id: string): Scenario["skins"] => {
  const st = STYLES.find((x) => x.id === id)!;
  return { ...DEFAULT.skins, [st.slot]: id };
};
const test = (t: Partial<TestEdge> = {}) => ({ test: { on: true, ...t } });
/** Enough islands besides a call and a game for every one to go slim. */
const crowd = { arc: { mode: "reminder" as const }, flare: { mode: "station" as const } };
const diver = (mode: DiverMode, long = false) => ({ diver: { mode, long } });
const fin = (mode: FinMode, o: { art?: boolean; long?: boolean; here?: boolean } = {}) => ({ fin: { mode, ...o } });

/** The bar every style is tried on: a call with a speaker, a game (picture behind), a message waiting as a slim view. */
const STYLE_BAR = { ...call({ speaking: "one" as const }), ...game, ...raid() };

export function cases(): Group[] {
  const g: Group[] = [];
  g.push({
    title: "EdgeCord alone",
    note: "Each state of EdgeCord's island, whole, default look",
    cases: [
      { label: "call, 1 person (us), nobody speaks", s: make(call({ people: 1, speaking: "none" })) },
      { label: "call, 4, one speaks (tone live)", s: make(call({ people: 4, speaking: "one" })) },
      { label: "call, 4, two speak", s: make(call({ people: 4, speaking: "two" })) },
      { label: "call, 8, a hidden speaker comes first, +3", s: make(call({ people: 8, speaking: "hidden" })) },
      { label: "call, no avatars (initials)", s: make(call({ people: 4, avatars: false })) },
      { label: "call, muted", s: make(call({ mute: true, speaking: "none" })) },
      { label: "call, deafened", s: make(call({ deaf: true, speaking: "none" })) },
      { label: "incoming call (tone ring)", s: make({ discord: { mode: "ring" } }) },
      { label: "DM, wide, time bar", s: make({ discord: { mode: "message", messages: 1 } }) },
      { label: "mention, 3 waiting (badge)", s: make({ discord: { mode: "message", messages: 3, mention: true } }) },
      { label: "message, long text", s: make({ discord: { mode: "message", long: true } }) },
      { label: "message, streamer mode (blurred)", s: make({ discord: { mode: "message", streamer: true } }) },
      { label: "someone joins (tone join)", s: make({ discord: { mode: "join" } }) },
      { label: "someone leaves (tone leave)", s: make({ discord: { mode: "leave" } }) },
      { label: "a favorite friend is in voice (Join)", s: make({ discord: { mode: "friend" } }) },
      { label: "a favorite channel opens (Join)", s: make({ discord: { mode: "opened" } }) },
      { label: "friend in voice, long names", s: make({ discord: { mode: "friend", long: true } }) },
      { label: "friend in voice, no picture (initial)", s: make({ discord: { mode: "friend", avatars: false } }) },
      { label: "friend in voice, French", s: make({ lang: "fr", discord: { mode: "friend" } }) },
      { label: "channel opens, French", s: make({ lang: "fr", discord: { mode: "opened" } }) },
      { label: "friend in voice, streamer mode (blurred)", s: make({ discord: { mode: "friend", streamer: true } }) },
      { label: "incoming call, streamer mode (blurred)", s: make({ discord: { mode: "ring", streamer: true } }) },
      { label: "someone joins, streamer mode (blurred)", s: make({ discord: { mode: "join", streamer: true } }) },
    ],
  });
  g.push({
    title: "RaiderFlare and FlareSync alone",
    note: "RaiderFlare's Custom islands (raid HUD, reminder) and its add-on FlareSync's pop-ups",
    cases: [
      { label: "raid", s: make({ ...off, ...raid() }) },
      { label: "raid, low ammo, voice open", s: make({ ...off, ...raid({ ammo: "low", voice: "both", health: 35, shield: 0 }) }) },
      { label: "raid, empty magazine", s: make({ ...off, ...raid({ ammo: "empty" }) }) },
      { label: "raid, downed (alert, danger)", s: make({ ...off, ...raid({ downed: true, health: 40 }) }) },
      { label: "reminder, starts in 3 min", s: make({ ...off, arc: { mode: "reminder" } }) },
      { label: "reminder, started (danger)", s: make({ ...off, arc: { mode: "reminder", started: true } }) },
      { label: "reminder, condition without art", s: make({ ...off, arc: { mode: "reminder", condition: "Unknown" } }) },
      { label: "FlareSync: quest step", s: make({ ...off, flare: { mode: "quest-step" } }) },
      { label: "FlareSync: quest ready", s: make({ ...off, flare: { mode: "quest-ready" } }) },
      { label: "FlareSync: workshop", s: make({ ...off, flare: { mode: "station" } }) },
      { label: "FlareSync: raid synced", s: make({ ...off, flare: { mode: "raid" } }) },
    ],
  });
  g.push({
    title: "EdgeStart alone",
    note: "A game running: cover, art behind, live dot, clock",
    cases: [
      { label: "game, cover and art", s: make({ ...off, ...game }) },
      { label: "game, cover, no art", s: make({ ...off, edgeplay: { mode: "game", hero: false } }) },
      { label: "game, no cover (letter)", s: make({ ...off, edgeplay: { mode: "game", cover: false, hero: false } }) },
      { label: "game, long name", s: make({ ...off, edgeplay: { mode: "game", long: true } }) },
    ],
  });
  g.push({
    title: "DiverLink alone",
    note: "DiverLink's pop-ups when the war moves: icon (red for danger), title, subtitle, time bar",
    cases: [
      { label: "new Major Order", s: make({ ...off, ...diver("order") }) },
      { label: "defense starts (danger)", s: make({ ...off, ...diver("defense") }) },
      { label: "planet held", s: make({ ...off, ...diver("held") }) },
      { label: "planet lost (danger)", s: make({ ...off, ...diver("lost") }) },
      { label: "planet liberated", s: make({ ...off, ...diver("liberated") }) },
      { label: "defense, long planet name", s: make({ ...off, ...diver("defense", true) }) },
      { label: "French: liberated, long name", s: make({ ...off, lang: "fr", ...diver("liberated", true) }) },
    ],
  });
  g.push({
    title: "EdgeFin alone",
    note: "What plays on the chosen Jellyfin player: poster (square for music), title, episode, pause; skip while an opening or the credits play",
    cases: [
      { label: "film", s: make({ ...off, ...fin("film") }) },
      { label: "episode, opening: skip", s: make({ ...off, ...fin("skip") }) },
      { label: "paused", s: make({ ...off, ...fin("paused") }) },
      { label: "music (square cover)", s: make({ ...off, ...fin("music") }) },
      { label: "no picture (icon)", s: make({ ...off, ...fin("film", { art: false }) }) },
      { label: "film, long name", s: make({ ...off, ...fin("film", { long: true }) }) },
      { label: "French: paused", s: make({ ...off, lang: "fr", ...fin("paused") }) },
      { label: "film on the Xeneon, waiting (no button)", s: make({ ...off, ...fin("film", { here: true }) }) },
      { label: "music on the Xeneon, paused (keeps its button)", s: make({ ...off, ...fin("music", { here: true }) }) },
    ],
  });
  g.push({
    title: "Captuwured alone",
    note: "What was just saved, with its picture, for 5 s; or why nothing was",
    cases: [
      { label: "clip saved", s: make({ ...off, captuwured: { mode: "clip" } }) },
      { label: "screenshot saved", s: make({ ...off, captuwured: { mode: "screenshot" } }) },
      { label: "clip saved, long game name", s: make({ ...off, captuwured: { mode: "clip", long: true } }) },
      { label: "failed (danger)", s: make({ ...off, captuwured: { mode: "failed" } }) },
      { label: "failed, long reason", s: make({ ...off, captuwured: { mode: "failed", long: true } }) },
    ],
  });
  g.push({
    title: "Sharing the bar (slim views)",
    note: "Several Edges at once: each goes slim, the bar grows; portrait has less room (dots, +N)",
    cases: [
      { label: "call + game", s: make({ ...call(), ...game }) },
      { label: "call + game + raid", s: make({ ...call(), ...game, ...raid() }) },
      { label: "ring + game + raid", s: make({ discord: { mode: "ring" }, ...game, ...raid() }) },
      { label: "message + game", s: make({ discord: { mode: "message", messages: 2 }, ...game }) },
      { label: "friend in voice + game", s: make({ discord: { mode: "friend" }, ...game }) },
      { label: "clip saved + call + game", s: make({ ...call(), ...game, captuwured: { mode: "clip" } }) },
      { label: "clip saved + call + game + raid", s: make({ ...call(), ...game, ...raid(), captuwured: { mode: "clip" } }) },
      { label: "capture failed + call + game + raid", s: make({ ...call(), ...game, ...raid(), captuwured: { mode: "failed" } }) },
      { label: "join + game", s: make({ discord: { mode: "join" }, ...game }) },
      { label: "call + reminder + FlareSync", s: make({ ...call(), arc: { mode: "reminder" }, flare: { mode: "quest-ready" } }) },
      { label: "call deafened + downed raid", s: make({ ...call({ deaf: true, speaking: "none" }), ...raid({ downed: true }) }) },
      { label: "all four: call slim", s: make({ ...call(), ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: ring slim (Answer, Decline)", s: make({ discord: { mode: "ring" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: message slim (badge, ring of time)", s: make({ discord: { mode: "message", messages: 2 }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: join slim (+)", s: make({ discord: { mode: "join" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: leave slim (−)", s: make({ discord: { mode: "leave" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: raid slim (rings)", s: make({ ...call(), ...game, ...raid(), flare: { mode: "station" } }) },
      { label: "all four: downed raid slim", s: make({ ...call(), ...game, ...raid({ downed: true }), flare: { mode: "station" } }) },
      { label: "call + game + DiverLink defense (slim icon)", s: make({ ...call(), ...game, ...diver("defense") }) },
      { label: "portrait, Edges app: call + EdgeFin film (slim, ring of the time)", s: make({ ...off, orientation: "portrait", active: "edges", ...call(), ...fin("film"), arc: { mode: "reminder" } }) },
      { label: "portrait, Edges app: call + EdgeFin opening (slim skip)", s: make({ ...off, orientation: "portrait", active: "edges", ...call(), ...fin("skip"), arc: { mode: "reminder" } }) },
      { label: "call + game + raid + DiverLink order", s: make({ ...call(), ...game, ...raid(), ...diver("order") }) },
      { label: "all four: game without cover slim", s: make({ ...call(), edgeplay: { mode: "game", cover: false }, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all five: clip saved", s: make({ ...call(), ...game, ...crowd, captuwured: { mode: "clip" } }) },

      { label: "portrait, Edges app: clip saved + call + game", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, captuwured: { mode: "clip" } }) },
      { label: "portrait, Edges app: all five, the clip saved stays whole", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, ...crowd, captuwured: { mode: "clip" } }) },
      { label: "portrait, Edges app: all five, the failure stays whole", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, ...crowd, captuwured: { mode: "failed" } }) },
      { label: "portrait, Edges app: call alone", s: make({ orientation: "portrait", active: "edges", ...call() }) },
      { label: "portrait, Edges app: call + game + raid", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, ...raid() }) },
      { label: "portrait, Edges app: all four (dots, +N)", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "portrait, Edges app: friend in voice + all others (slim: +, ring of time)", s: make({ orientation: "portrait", active: "edges", discord: { mode: "friend" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "portrait, Edges app: message + game + raid", s: make({ orientation: "portrait", active: "edges", discord: { mode: "message", messages: 2 }, ...game, ...raid() }) },
    ],
  });
  g.push({
    title: "Settings",
    note: "What the island settings change",
    cases: [
      { label: "quiet while playing: the message waits", s: make({ islands: { quietInGame: true }, discord: { mode: "message" }, ...game }) },
      { label: "quiet while playing: the clip saved waits", s: make({ islands: { quietInGame: true }, ...off, captuwured: { mode: "clip" }, ...game }) },
      { label: "EdgeCord muted", s: make({ islands: { muted: ["discord"] }, ...call(), ...game }) },
      { label: "EdgeFin muted", s: make({ ...off, islands: { muted: ["jellyfin"] }, ...call(), ...fin("film") }) },
      { label: "DiverLink muted: its pop-up waits", s: make({ islands: { muted: ["helldivers"] }, ...call(), ...diver("defense") }) },

      { label: "animations off (no time bar)", s: make({ islands: { animations: false }, discord: { mode: "message" }, ...game }) },
      { label: "Lite mode", s: make({ lite: true, discord: { mode: "message" }, ...game }) },
      { label: "French", s: make({ lang: "fr", discord: { mode: "message", mention: true, messages: 2 }, ...game, ...raid() }) },
    ],
  });
  g.push({
    title: "Any Edge (Test Edge)",
    note: "A made-up third-party Edge giving each IslandSpec field, leading kind, tone and button kind; then an old-style Edge drawing its own pill",
    cases: [
      { label: "icon, title, subtitle (info)", s: make({ ...off, ...test() }) },
      { label: "coloured icon", s: make({ ...off, ...test({ leading: "icon-color" }) }) },
      { label: "meters", s: make({ ...off, ...test({ leading: "meters", subtitle: false }) }) },
      { label: "square picture", s: make({ ...off, ...test({ leading: "image" }) }) },
      { label: "round picture", s: make({ ...off, ...test({ leading: "round" }) }) },
      { label: "poster", s: make({ ...off, ...test({ leading: "poster" }) }) },
      { label: "picture with a ring at 60 %", s: make({ ...off, ...test({ leading: "ring" }) }) },
      { label: "faces", s: make({ ...off, ...test({ leading: "faces" }) }) },
      { label: "no leading, title only", s: make({ ...off, ...test({ leading: "none", subtitle: false, actions: "none" }) }) },
      { label: "wide, badge 3, time bar", s: make({ ...off, ...test({ size: "wide", badge: 3, progress: 600000, actions: "none" }) }) },
      { label: "clock, live dot, backdrop", s: make({ ...off, ...test({ timer: "long", live: true, backdrop: true, actions: "none" }) }) },
      { label: "short clock", s: make({ ...off, ...test({ timer: "short", actions: "none" }) }) },
      { label: "blurred (streamer)", s: make({ ...off, ...test({ blur: true }) }) },
      { label: "tone ring, accept pulsing (call)", s: make({ ...off, ...test({ priority: "call", tone: "ring", actions: "accept-pulse" }) }) },
      { label: "tone live", s: make({ ...off, ...test({ priority: "live", tone: "live" }) }) },
      { label: "tone join", s: make({ ...off, ...test({ tone: "join", leading: "faces" }) }) },
      { label: "tone leave", s: make({ ...off, ...test({ tone: "leave", leading: "faces" }) }) },
      { label: "tone danger, danger button (alert)", s: make({ ...off, ...test({ priority: "alert", tone: "danger", actions: "danger" }) }) },
      { label: "pressed button", s: make({ ...off, ...test({ actions: "pressed" }) }) },
      { label: "hold button", s: make({ ...off, ...test({ actions: "hold" }) }) },
      { label: "three buttons", s: make({ ...off, ...test({ actions: "three" }) }) },
      { label: "slim, picture only (all five)", s: make({ ...call(), ...game, ...crowd, ...test({ leading: "round", progress: 600000, badge: 2 }) }) },
      { label: "no slim view (all five)", s: make({ ...call(), ...game, ...crowd, ...test({ slim: "same" }) }) },
      { label: "old-style Edge (its own pill)", s: make({ ...off, legacy: true }) },
      { label: "old-style Edge + call + game", s: make({ ...call(), ...game, legacy: true }) },
    ],
  });
  g.push({
    title: "In context (the whole screen)",
    note: "The cases where what is around the islands counts: the view under them (it moves or hides them), the upright Home, a see-through material over real content",
    cases: [
      { label: "Home with a call", s: make({ ...call(), ...game }) },
      { label: "portrait, Home: the island above the clock", s: make({ orientation: "portrait", ...call() }) },
      { label: "EdgeCord on screen: its island hides", s: make({ active: "discord", ...call(), ...game }) },
      { label: "RaiderFlare on screen + FlareSync pop-up", s: make({ ...off, active: "arc-raiders", ...raid(), flare: { mode: "raid" } }) },
      { label: "DiverLink on screen: its pop-up hides, a call shows", s: make({ active: "helldivers", ...call(), ...diver("defense") }) },
      { label: "EdgeFin on screen: its island hides, a call shows", s: make({ ...off, active: "jellyfin", ...call(), ...fin("film") }) },
      { label: "portrait, EdgeFin on screen + call", s: make({ ...off, orientation: "portrait", active: "jellyfin", ...call(), ...fin("skip") }) },
      { label: "portrait, DiverLink on screen + call", s: make({ orientation: "portrait", active: "helldivers", ...call() }) },
      { label: "Captuwured on screen: its button says it, no island", s: make({ active: "captuwured", ...call(), captuwured: { mode: "clip" } }) },
      { label: "Edges app on screen", s: make({ active: "edges", ...call(), ...game }) },
      { label: "portrait, Edges app: call + game + raid", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, ...raid() }) },
      { label: "Media on screen", s: make({ active: "media", ...call(), ...game }) },
      ...STYLES.filter((st) => st.slot === "material").map(({ id }) => ({ label: `${id} over EdgeStart's art`, s: make({ ...STYLE_BAR, active: "edgeplay", skins: one(id) }) })),
    ].map((c) => ({ ...c, context: true })),
  });
  const combos = styleCombos();
  const styles: Case[] = [];
  for (const lite of [false, true])
    for (const skins of combos)
      styles.push({ label: `${styleName(skins)}${lite ? ", Lite" : ""}`, s: make({ ...STYLE_BAR, skins, lite }) });
  g.push({
    title: "Styles",
    note: `Every set of styles that can be worn together (${combos.length}, from cosmetics/*), on the same bar (call, game, raid), then in Lite mode`,
    cases: styles,
  });
  g.push({
    title: "Styles on single islands",
    note: "Each style alone on the islands with the most layers: ring, message with time bar, game art, downed raid",
    cases: STYLES.flatMap(({ id }) => {
      const skins = one(id);
      return [
        { label: `${id}: ring`, s: make({ skins, discord: { mode: "ring" } }) },
        { label: `${id}: message`, s: make({ skins, discord: { mode: "message", messages: 2 } }) },
        { label: `${id}: game`, s: make({ skins, ...off, ...game }) },
        { label: `${id}: downed raid`, s: make({ skins, ...off, ...raid({ downed: true }) }) },
      ];
    }),
  });
  return g;
}
