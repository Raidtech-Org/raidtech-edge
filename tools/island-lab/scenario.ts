// What the island lab can set: every input that changes what the Edge Islands show (the Edges' states, the island
// settings, the styles worn, Lite mode, the view on screen, the orientation, the language). Shared by the control
// page (lab.tsx), the screen (screen.tsx) and the contact sheet (the CASES below).

export type DiscordMode = "off" | "call" | "ring" | "message" | "join" | "leave";
export type ArcMode = "off" | "raid" | "reminder";
export type FlareMode = "off" | "quest-step" | "quest-ready" | "station" | "raid";
export type PlayMode = "off" | "game";

export interface Scenario {
  lang: "en" | "fr";
  /** The view on screen: its own island is not shown (an add-on's notification still is). */
  active: "home" | "edges" | "media" | "discord" | "arc-raiders" | "edgeplay";
  orientation: "landscape" | "portrait";
  /** Pop-ups and join / leave stay instead of going after 6 s / 3.5 s. */
  hold: boolean;
  lite: boolean;
  islands: { enabled: boolean; animations: boolean; quietInGame: boolean; muted: string[] };
  skins: { shape: "" | "notch"; material: "" | "liquid-glass" | "edge-tint"; effect: "" | "sound-aura" };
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
}

export const DEFAULT: Scenario = {
  lang: "en",
  active: "home",
  orientation: "landscape",
  hold: true,
  lite: false,
  islands: { enabled: true, animations: true, quietInGame: false, muted: [] },
  skins: { shape: "", material: "", effect: "" },
  discord: { mode: "call", people: 4, avatars: true, speaking: "one", mute: false, deaf: false, messages: 1, mention: false, streamer: false, long: false },
  arc: { mode: "off", health: 82, shield: 60, ammo: "ok", downed: false, voice: "none", started: false, condition: "Matriarch" },
  flare: { mode: "off" },
  edgeplay: { mode: "off", cover: true, hero: true, long: false },
};

export const skinList = (s: Scenario) => [s.skins.shape, s.skins.material, s.skins.effect].filter(Boolean);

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

/** The style combinations: every shape × material × effect (no style conflicts with another today). */
const SHAPES = ["", "notch"] as const;
const MATERIALS = ["", "liquid-glass", "edge-tint"] as const;
const EFFECTS = ["", "sound-aura"] as const;
const styleName = (k: Scenario["skins"]) => [k.shape, k.material, k.effect].filter(Boolean).join(" + ") || "default";

/** The bar every style is tried on: a call with a speaker, a game (picture behind), a message waiting as a slim view. */
const STYLE_BAR = { ...call({ speaking: "one" as const }), ...game, ...raid() };

export function cases(): Group[] {
  const g: Group[] = [];
  g.push({
    title: "EdgeCord alone",
    note: "Each state of EdgeCord's island, whole, default look, Home on screen",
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
    title: "Sharing the bar (slim views)",
    note: "Several Edges at once: each goes slim, the bar grows; portrait has less room (dots, +N)",
    cases: [
      { label: "call + game", s: make({ ...call(), ...game }) },
      { label: "call + game + raid", s: make({ ...call(), ...game, ...raid() }) },
      { label: "ring + game + raid", s: make({ discord: { mode: "ring" }, ...game, ...raid() }) },
      { label: "message + game", s: make({ discord: { mode: "message", messages: 2 }, ...game }) },
      { label: "join + game", s: make({ discord: { mode: "join" }, ...game }) },
      { label: "call + reminder + FlareSync", s: make({ ...call(), arc: { mode: "reminder" }, flare: { mode: "quest-ready" } }) },
      { label: "call deafened + downed raid", s: make({ ...call({ deaf: true, speaking: "none" }), ...raid({ downed: true }) }) },
      { label: "all four: call slim", s: make({ ...call(), ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: ring slim (Answer only)", s: make({ discord: { mode: "ring" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: message slim (badge, ring of time)", s: make({ discord: { mode: "message", messages: 2 }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: join slim (+)", s: make({ discord: { mode: "join" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: leave slim (−)", s: make({ discord: { mode: "leave" }, ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "all four: raid slim (rings)", s: make({ ...call(), ...game, ...raid(), flare: { mode: "station" } }) },
      { label: "all four: downed raid slim", s: make({ ...call(), ...game, ...raid({ downed: true }), flare: { mode: "station" } }) },
      { label: "all four: game without cover slim", s: make({ ...call(), edgeplay: { mode: "game", cover: false }, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "portrait, Home: no room under the clock (hidden)", s: make({ orientation: "portrait", ...call() }) },
      { label: "portrait, Edges app: call alone", s: make({ orientation: "portrait", active: "edges", ...call() }) },
      { label: "portrait, Edges app: call + game + raid", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, ...raid() }) },
      { label: "portrait, Edges app: all four (dots, +N)", s: make({ orientation: "portrait", active: "edges", ...call(), ...game, arc: { mode: "reminder" }, flare: { mode: "station" } }) },
      { label: "portrait, Edges app: message + game + raid", s: make({ orientation: "portrait", active: "edges", discord: { mode: "message", messages: 2 }, ...game, ...raid() }) },
    ],
  });
  g.push({
    title: "Settings and views",
    note: "What the island settings and the view on screen change",
    cases: [
      { label: "quiet while playing: the message waits", s: make({ islands: { quietInGame: true }, discord: { mode: "message" }, ...game }) },
      { label: "EdgeCord muted", s: make({ islands: { muted: ["discord"] }, ...call(), ...game }) },
      { label: "EdgeCord on screen: its island hides", s: make({ active: "discord", ...call(), ...game }) },
      { label: "RaiderFlare on screen + FlareSync pop-up", s: make({ ...off, active: "arc-raiders", ...raid(), flare: { mode: "raid" } }) },
      { label: "Edges app on screen", s: make({ active: "edges", ...call(), ...game }) },
      { label: "Media on screen", s: make({ active: "media", ...call(), ...game }) },
      { label: "animations off (no time bar)", s: make({ islands: { animations: false }, discord: { mode: "message" }, ...game }) },
      { label: "Lite mode", s: make({ lite: true, discord: { mode: "message" }, ...game }) },
      { label: "French", s: make({ lang: "fr", discord: { mode: "message", mention: true, messages: 2 }, ...game, ...raid() }) },
    ],
  });
  const styles: Case[] = [];
  for (const lite of [false, true])
    for (const shape of SHAPES)
      for (const material of MATERIALS)
        for (const effect of EFFECTS) {
          const skins = { shape, material, effect } as Scenario["skins"];
          styles.push({ label: `${styleName(skins)}${lite ? ", Lite" : ""}`, s: make({ ...STYLE_BAR, skins, lite }) });
        }
  g.push({ title: "Styles", note: "Every shape × material × effect, worn together, on the same bar (call, game, raid), then in Lite mode", cases: styles });
  g.push({
    title: "Styles on single islands",
    note: "Each style alone on the islands with the most layers: ring, message with time bar, game art, downed raid",
    cases: (["notch", "liquid-glass", "edge-tint", "sound-aura"] as const).flatMap((id) => {
      const skins: Scenario["skins"] = { shape: "", material: "", effect: "" };
      if (id === "notch") skins.shape = id;
      else if (id === "sound-aura") skins.effect = id;
      else skins.material = id;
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
