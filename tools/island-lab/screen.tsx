// The island lab's screen: the real interface (shell, dock, views, Edge Islands) and the real Edges (EdgeCord,
// RaiderFlare, FlareSync, EdgeStart, DiverLink, EdgeFin, Captuwured), started like main.tsx does, with the hub replaced by fakeHub.ts answering
// from a scenario (scenario.ts). The scenario comes in the page's hash, then from the lab page (postMessage):
// data changes go in live (so islands morph as they would), a new view or orientation reloads.
import { render } from "preact";
import { DISCORD_ID, STORE_ID, UI_ID, type DiscordNotification, type DiscordState, type DiscordVoiceUser, type PackageInfo } from "@raidtech/protocol";
import "../../apps/widget/src/styles.css";
import "../../apps/widget/src/lite.css";
import { hub } from "../../apps/widget/src/hub.ts";
import { syncIslandSettings } from "../../apps/widget/src/islands/store.ts";
import { syncDockLayout, syncLite } from "../../apps/widget/src/modules/registry.ts";
import { startPackages } from "../../apps/widget/src/packages.ts";
import { installSdk } from "../../apps/widget/src/sdk.ts";
import { App } from "../../apps/widget/src/shell/App.tsx";
import { useAllAddons } from "../../apps/widget/src/addons.ts";
import { useHubStatus } from "../../apps/widget/src/hooks.ts";
import { IslandHost, IslandProbes } from "../../apps/widget/src/islands/Host.tsx";
import { useModules } from "../../apps/widget/src/modules/registry.ts";
import { dismissPopup } from "../../apps/widget/src/modules/discord/store.ts";
import { dropPopup, currentPopup } from "../../modules/flaresync/store.ts";
import { currentPopup as diverPopup, dropPopup as dropDiverPopup } from "../../modules/helldivers/store.ts";
import type { HdAlert, HdState } from "../../modules/helldivers/types.ts";
import type { ArcRaid, ArcState } from "../../modules/arc-raiders/types.ts";
import type { Capture, CaptuwuredState } from "../../modules/captuwured/types.ts";
import type { EdgePlayState } from "../../modules/edgeplay/types.ts";
import { CLIENT_ID as FIN_CLIENT } from "../../modules/jellyfin/store.ts";
import type { JfNow, JfState } from "../../modules/jellyfin/types.ts";
import type { FlarePopup } from "../../modules/flaresync/types.ts";
import { notices } from "../../modules/captuwured/store.ts";
import { decode, skinList, STYLES, type Scenario } from "./scenario.ts";
import { LEGACY_ID, registerTestEdges, setTestScenario, TEST_ID } from "./testEdge.tsx";

declare global {
  interface Window {
    __labHold?: boolean;
  }
}

const fake = hub as unknown as {
  modules: { id: string; name: string; version: string }[];
  handler: (m: string, a: string, p: unknown) => unknown;
  emit(m: string, e: string, p: unknown): void;
  listening(m: string, e: string): boolean;
};

let s: Scenario = decode(location.hash);
const T0 = Date.now();
const fr = () => s.lang === "fr";

// ---------- made-up content ----------

const NAMES = ["Alex", "Maya", "Jules", "Théo", "Sam", "Lou", "Noé", "Zoé"];
const JOINER = "Inès";
const av = (name: string) => (s.discord.avatars ? `/lab/av/${name.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase()}.svg` : undefined);

function voiceUser(name: string, i: number, speaking: boolean): DiscordVoiceUser {
  return { id: `u-${name}`, name, avatar: av(name), speaking, mute: false, deaf: false, volume: 100, localMute: false, self: i === 0, streaming: false, video: false };
}

function users(withJoiner: boolean): DiscordVoiceUser[] {
  const d = s.discord;
  const n = Math.max(1, Math.min(8, d.people));
  const speakers = new Set<number>(d.speaking === "one" ? [1] : d.speaking === "two" ? [1, 2] : d.speaking === "hidden" ? [n - 1] : []);
  const list = NAMES.slice(0, n).map((name, i) => voiceUser(name, i, speakers.has(i) && i < n && !(i === 0 && (d.mute || d.deaf))));
  if (withJoiner) list.push(voiceUser(JOINER, 9, false));
  return list;
}

function discordState(withJoiner = s.discord.mode === "leave"): DiscordState {
  const d = s.discord;
  const inCall = d.mode === "call" || d.mode === "join" || d.mode === "leave";
  return {
    status: "ready",
    user: { id: "u-Alex", name: "Alex" },
    mute: d.mute || d.deaf,
    deaf: d.deaf,
    inputVolume: 100,
    outputVolume: 100,
    mode: "voice",
    channel: inCall
      ? { id: "vc-1", name: fr() ? "Escouade du soir" : "Evening squad", guild: "Harbor Lights", since: T0 - 42 * 60_000 - 17_000, users: users(withJoiner) }
      : null,
    chat: null,
    favorites: [],
    pinnedGuilds: [],
    recentGuilds: [],
    video: false,
    screenshare: false,
    inputDevices: [],
    outputDevices: [],
    noiseSuppression: true,
    echoCancellation: true,
    autoGain: true,
    unread: d.mode === "message" ? d.messages : 0,
    ringing:
      d.mode === "ring"
        ? { id: "ring-1", kind: "call", channelId: "dm-noa", title: "Noa", body: "", icon: av("Noa"), timestamp: T0, direct: true }
        : null,
    missingScopes: false,
  };
}

const BODIES_EN = ["are we still on for tonight?", "I saved you a seat", "lobby is open, join when ready"];
const BODIES_FR = ["toujours partant pour ce soir ?", "je t'ai gardé une place", "le salon est ouvert, rejoins quand tu veux"];
const LONG_EN = "honestly the last round was wild, we need to talk strategy before the next one, call me when you are back";
const LONG_FR = "franchement la dernière manche était folle, faut qu'on parle stratégie avant la prochaine, appelle-moi quand tu reviens";

function notifications(): DiscordNotification[] {
  const d = s.discord;
  const authors = d.long ? ["Maximilienne-Aurore", "Jules", "Théo"] : ["Jules", "Maya", "Théo"];
  return Array.from({ length: Math.max(1, Math.min(3, d.messages)) }, (_, i) => {
    const author = authors[i % authors.length]!;
    const body = d.long ? (fr() ? LONG_FR : LONG_EN) : (fr() ? BODIES_FR : BODIES_EN)[i % 3]!;
    return {
      id: `msg-${i + 1}`,
      kind: d.mention ? "mention" : "dm",
      channelId: d.mention ? "tc-general" : `dm-${author}`,
      title: d.mention ? `${author} (#${fr() ? "général" : "general"}, Harbor Lights)` : author,
      body: d.mention && i === 0 ? "" : body,
      icon: av(author),
      timestamp: T0 - (3 - i) * 1000,
      direct: !d.mention,
    };
  });
}

/** A favorite friend in voice, or someone who opens a favorite channel. */
function voiceAlert(): DiscordNotification {
  const { long, mode } = s.discord;
  const name = long ? "Maximilienne-Aurore" : "Maya";
  const channel = long ? (fr() ? "Salon des longues soirées stratégie" : "The very long strategy evenings") : fr() ? "Détente" : "Chill lounge";
  return { id: "voice-1", kind: "voice", channelId: "vc-2", title: name, body: "", icon: av(name), timestamp: T0, direct: false, voice: { channelId: "vc-2", channel, guildId: "g-1", guild: "Harbor Lights", userId: `u-${name}`, friend: mode === "friend" } };
}

const AMMO = { ok: [30], low: [30, 25, 20, 15, 10, 6], empty: [30, 25, 20, 15, 10, 5, 0] } as const;

function arcRaid(ammo: number): ArcRaid {
  const a = s.arc;
  const live = a.mode === "raid";
  return {
    link: "open",
    stats: live
      ? {
          health: a.health,
          shield: a.downed ? 0 : a.shield,
          ammo,
          ammoReserve: 120,
          inMatch: 1,
          playerStatus: a.downed ? 2 : 1,
          partyOpen: a.voice === "party" || a.voice === "both" ? 1 : 0,
          proximityOpen: a.voice === "proximity" || a.voice === "both" ? 1 : 0,
        }
      : { inMatch: 0, playerStatus: 0 },
    emotes: [],
  };
}

const CONDITION_LABEL: Record<Scenario["arc"]["condition"], [string, string]> = {
  Matriarch: ["Matriarch", "Matriarche"],
  "Night Raid": ["Night Raid", "Raid nocturne"],
  "Cold Snap": ["Cold Snap", "Vague de froid"],
  "Electromagnetic Storm": ["Electromagnetic Storm", "Tempête électromagnétique"],
  Unknown: ["Supply Rain", "Pluie de ravitaillement"],
};

function arcState(): ArcState {
  const a = s.arc;
  const start = a.started ? T0 - 40_000 : T0 + 3 * 60_000 + 7_000;
  const [en, frLabel] = CONDITION_LABEL[a.condition];
  return {
    region: "europe",
    favorites: [`event:${a.condition === "Unknown" ? "Supply Rain" : a.condition}`],
    events:
      a.mode === "reminder"
        ? [{ name: a.condition === "Unknown" ? "Supply Rain" : a.condition, label: fr() ? frLabel : en, mapId: "dam-battleground", map: fr() ? "Barrage" : "Dam Battleground", category: "major", icon: "/lab/cond-icon.svg", start, end: start + 3_600_000 }]
        : [],
    maps: [],
    names: [],
    source: "embark",
    raid: { autoOpen: false, hidden: [], animations: true, radar: true },
    fetchedAt: T0,
    error: null,
  };
}

let flareKey = 0;
const FLARE_TEXT: Record<Exclude<Scenario["flare"]["mode"], "off">, FlarePopup> = {
  "quest-step": { key: "", kind: "quest-step", text: { en: "Signal Lost: step 2 of 3", fr: "Signal perdu : étape 2 sur 3" } },
  "quest-ready": { key: "", kind: "quest-ready", text: { en: "Signal Lost", fr: "Signal perdu" } },
  station: { key: "", kind: "station", text: { en: "Gunsmith level 3", fr: "Armurier niveau 3" } },
  raid: { key: "", kind: "raid", text: { en: "New raid", fr: "Nouveau raid" }, map: "the-spaceport" },
};

function flareState(): unknown {
  const m = s.flare.mode;
  return { setup: "ok", fetchedAt: Date.now(), popups: m === "off" ? [] : [{ ...FLARE_TEXT[m], key: `lab-${++flareKey}` }], stations: [] };
}

function playState(): EdgePlayState {
  const p = s.edgeplay;
  return {
    games: [
      {
        id: "steam:4242",
        source: "steam",
        name: p.long ? "Tidewater: The Lighthouse Keeper's Long Night" : "Tidewater",
        sizeOnDisk: 12_000_000_000,
        lastPlayed: T0,
        playtimeMin: 1200,
        updatePending: false,
        favorite: true,
        hidden: false,
        cover: p.cover ? "/lab/cover.svg" : undefined,
        hero: p.hero ? "/lab/hero.svg" : undefined,
      },
    ],
    sort: "recent",
    view: "featured",
    animations: true,
    consoleKeys: false,
    running: p.mode === "game" ? { id: "steam:4242", since: T0 - 72 * 60_000 - 5_000 } : null,
    scannedAt: T0,
  } as EdgePlayState;
}

// DiverLink: a made-up war (planets, order and dispatch that do not exist in the game).
const PLANETS: [string, string, string][] = [
  ["Kestrel IV", "Kestrel IV", "Varro"],
  ["Hollow Meridian", "Méridien creux", "Varro"],
  ["Ost Lantern", "Lanterne d'Ost", "Calder"],
  ["Brine Fields", "Champs de saumure", "Calder"],
  ["Tamsin Reach", "Confins de Tamsin", "Ulmo"],
  ["Pell VII", "Pell VII", "Ulmo"],
];
const LONG_PLANET: [string, string] = ["Greater Ashwater Basin Colony", "Grande colonie du bassin d'Ashwater"];
let diverKey = 0;
const planet = (i: number) => (fr() ? PLANETS[i]![1] : PLANETS[i]![0]);

function diverState(withAlert: boolean): HdState {
  const d = s.diver;
  const name = d.long ? (fr() ? LONG_PLANET[1] : LONG_PLANET[0]) : planet(0);
  const alerts: HdAlert[] =
    withAlert && d.mode !== "off"
      ? [{ id: `lab-${++diverKey}`, at: Date.now(), kind: d.mode, title: d.mode === "order" ? (fr() ? `Tenir ${planet(0)} (+2)` : `Hold ${planet(0)} (+2)`) : name, planet: d.mode === "order" ? undefined : 0, enemy: 3 }]
      : [];
  const hour = 3_600_000;
  return {
    source: "arrowhead",
    fetchedAt: T0,
    players: 61_204,
    order: {
      id: 7,
      title: fr() ? "Ordre prioritaire" : "Major Order",
      brief: fr()
        ? "Tenez <i=1>Kestrel IV</i> et libérez <i=1>Hollow Meridian</i> avant que la flotte ennemie n'atteigne le secteur Varro."
        : "Hold <i=1>Kestrel IV</i> and liberate <i=1>Hollow Meridian</i> before the enemy fleet reaches the Varro sector.",
      tasks: [
        { type: 13, label: fr() ? `Tenir ${planet(0)}` : `Hold ${planet(0)}`, planet: 0, progress: 1, done: true },
        { type: 11, label: fr() ? `Libérer ${planet(1)}` : `Liberate ${planet(1)}`, planet: 1, progress: 0, done: false },
        { type: 3, label: fr() ? "Éliminer des Automates" : "Kill Automatons", goal: 2_000_000, progress: 1_240_000, done: false },
      ],
      endsAt: T0 + 52 * hour,
      medals: 45,
    },
    fronts: [
      { index: 0, name: planet(0), sector: PLANETS[0]![2], kind: "defense", enemy: 3, progress: 0.62, regen: 0, players: 18_400, endsAt: T0 + 9 * hour, inOrder: true },
      { index: 1, name: planet(1), sector: PLANETS[1]![2], kind: "liberation", enemy: 3, progress: 0.41, regen: 0.021, players: 22_950, inOrder: true },
      { index: 2, name: planet(2), sector: PLANETS[2]![2], kind: "defense", enemy: 2, progress: 0.18, regen: 0, players: 3_310, endsAt: T0 + 40 * 60_000, inOrder: false },
      { index: 3, name: planet(3), sector: PLANETS[3]![2], kind: "liberation", enemy: 2, progress: 0.77, regen: 0.013, players: 9_020, inOrder: false },
      { index: 4, name: planet(4), sector: PLANETS[4]![2], kind: "liberation", enemy: 4, progress: 0.05, regen: 0.033, players: 4_870, inOrder: false },
      { index: 5, name: planet(5), sector: PLANETS[5]![2], kind: "liberation", enemy: 2, progress: 0, regen: 0.028, players: 650, inOrder: false },
    ],
    news: [
      {
        id: 1,
        at: T0 - hour,
        text: fr() ? "<i=3>NOUVEL ORDRE PRIORITAIRE</i>\n\nLe Haut commandement attend votre victoire sur <i=1>Kestrel IV</i>." : "<i=3>NEW MAJOR ORDER</i>\n\nHigh Command expects victory on <i=1>Kestrel IV</i>.",
      },
    ],
    alerts,
    settings: { order: true, defense: true, results: true, onlyOrder: false },
  };
}

// EdgeFin: a made-up film, episode or album playing in the living room.
function finState(): JfState {
  const f = s.fin;
  const music = f.mode === "music";
  const episode = f.mode === "skip";
  const minutes = music ? 4 : episode ? 47 : 118;
  return {
    setup: "ok",
    server: { name: "Attic", url: "http://attic.local:8096", version: "10.11.4" },
    user: "Alex",
    found: [],
    // On this screen, a film waits (paused) while another view is shown.
    target: f.here ? "here" : "tv",
    here: f.here && f.mode !== "off" ? { client: FIN_CLIENT, key: `lab-${f.mode}`, url: "/lab/none", hls: false, video: !music, first: true, last: true, now: now()! } : undefined,
    settings: { island: true, skip: true },
    players: [
      {
        id: "session",
        deviceId: "tv",
        device: fr() ? "Télé du salon" : "Living room TV",
        client: "Jellyfin Android TV",
        commands: ["Mute", "Unmute", "SetVolume"],
        now: now(),
      },
    ],
  };
  function now(): JfNow | undefined {
    return f.mode === "off"
            ? undefined
            : {
                id: `lab-${f.mode}`,
                kind: music ? "song" : episode ? "episode" : "movie",
                title: f.long ? "The Cartographer's Daughter and the Very Long Way Back Home" : music ? "Cirrus" : episode ? "The Harbormaster" : "Orbit Eleven",
                subtitle: music ? "Mira Oslen · Glass Weather" : episode ? "Harbor Nine · S2 E3" : "2024",
                poster: f.art ? "/lab/cover.svg" : undefined,
                square: music || undefined,
                backdrop: f.art && !music ? "/lab/hero.svg" : undefined,
                duration: minutes * 60_000,
                position: episode ? 70_000 : minutes * 60_000 * 0.36,
                at: Date.now(),
                paused: f.mode === "paused",
                muted: false,
                volume: 70,
                canSeek: true,
                audio: [{ index: 1, label: "English - Dolby Digital+ 5.1" }, { index: 2, label: "French - AAC stereo" }],
                subs: music ? [] : [{ index: 3, label: "English" }, { index: 4, label: "French" }],
                audioIndex: 1,
                subIndex: 3,
                chapters: [],
                segments: episode ? [{ kind: "intro", start: 60_000, end: 600_000 }] : [],
                queue: 1,
              };
  }
}

const capture = (): Capture => ({
  media: 7,
  kind: s.captuwured.mode === "screenshot" ? "screenshot" : "clip",
  game: s.captuwured.long ? "Tidewater: The Lighthouse Keeper's Long Night" : "Tidewater",
  taken_at: "2026-05-12 21:04:33",
  duration_ms: s.captuwured.mode === "screenshot" ? null : 60_000,
  favourite: false,
});

/** Whatever the capture, its picture is the made-up scene. */
const captuwuredState = (): CaptuwuredState => ({
  link: "open",
  status: { running: true, error: null, game: "Tidewater", recording: true, seconds: 60 },
  factors: [2, 3, 4],
  recent: [capture()],
  pictures: "/lab/hero.svg?",
});

function applyCaptuwured() {
  const { mode, long } = s.captuwured;
  if (mode === "off") return notices.clear();
  if (mode !== "failed") return fake.emit("captuwured", "saved", capture());
  const message = long
    ? fr() ? "Aucun encodeur vidéo trouvé sur cette carte graphique : mets son pilote à jour" : "No video encoder found on this graphics card: update its driver"
    : fr() ? "Le disque est plein" : "The disk is full";
  fake.emit("captuwured", "failed", { message });
}

const packages = (): PackageInfo[] => [
  { id: "discord", name: "EdgeCord", version: "1.7.0", source: "store", icon: "/lab/m/discord/icon.svg" },
  { id: "arc-raiders", name: "RaiderFlare", version: "1.13.1", source: "store", icon: "/lab/m/arc-raiders/icon.svg" },
  { id: "flaresync", name: "FlareSync", version: "1.8.1", source: "store", icon: "/lab/m/flaresync/icon.svg", addonOf: "arc-raiders" },
  { id: "edgeplay", name: "EdgeStart", version: "1.7.3", source: "store", icon: "/lab/m/edgeplay/icon.svg" },
  { id: "helldivers", name: "DiverLink", version: "1.0.0", source: "store", icon: "/lab/m/helldivers/icon.svg" },
  { id: "jellyfin", name: "EdgeFin", version: "1.0.0", source: "store", icon: "/lab/m/jellyfin/icon.svg" },
  { id: "captuwured", name: "Captuwured", version: "1.1.0", source: "local", icon: "/lab/m/captuwured/icon.svg" },
  ...(made() ? [
    { id: TEST_ID, name: "Test Edge", version: "1.0.0", source: "local", icon: "/lab/m/discord/icon.svg" },
    { id: LEGACY_ID, name: "Old-style Edge", version: "0.9.0", source: "local", icon: "/lab/m/edgeplay/icon.svg" },
  ] : []),
  ...STYLES.map(({ id, name, slot, version }): PackageInfo => ({ id, name, version, source: "store", kind: "cosmetic", target: "island", slot, style: `/cosmetics/${id}/skin.css`, icon: `/cosmetics/${id}/icon.svg` })),
];

const uiSettings = () => ({
  blockMouse: false,
  lite: s.lite,
  dock: { order: [], hidden: [] },
  islands: { ...s.islands, avoid: "move", position: "top", max: 3, skins: skinList(s) },
});

// ---------- the fake hub's answers ----------

/** The made-up Edges are there only in the scenarios that use them (turning them on or off reloads the screen). */
function made() {
  return s.test.on || s.legacy;
}

fake.modules = ["ui", "store", "media", "system", "launcher", "discord", "arc-raiders", "flaresync", "edgeplay", "helldivers", "jellyfin", "captuwured", ...(made() ? [TEST_ID, LEGACY_ID] : [])].map((id) => ({ id, name: id, version: "lab" }));
fake.handler = (module, action) => {
  if (module === UI_ID && (action === "settings" || action === "set-settings")) return uiSettings();
  if (module === STORE_ID && action === "list") return { packages: packages() };
  if (module === DISCORD_ID && action === "state") return discordState();
  if (module === DISCORD_ID && (action === "messages" || action === "notifications" || action === "dms" || action === "friends")) return [];
  if (module === "arc-raiders" && action === "state") return arcState();
  if (module === "arc-raiders" && action === "raid") return arcRaid(AMMO[s.arc.ammo].at(-1)!);
  if (module === "flaresync" && action === "state") return flareState();
  if (module === "edgeplay" && action === "state") return playState();
  if (module === "helldivers" && action === "state") return diverState(false);
  if (module === "jellyfin" && action === "state") return finState();
  if (module === "captuwured" && action === "state") return captuwuredState();
  throw new Error("lab: no data");
};

// ---------- applying a scenario ----------

function applyDiscord(prev: Scenario | undefined) {
  for (const n of notifications()) dismissPopup(n.id);
  dismissPopup("voice-1");
  try {
    localStorage.setItem("raidtech:discord.streamer", JSON.stringify(s.discord.streamer));
  } catch {
    /* no storage */
  }
  const d = s.discord;
  if (d.mode === "join" || d.mode === "leave") {
    // The event is someone appearing in / going from the call we are in: the call first, then the change.
    fake.emit(DISCORD_ID, "state", discordState(d.mode === "leave"));
    setTimeout(() => fake.emit(DISCORD_ID, "state", discordState(d.mode === "join")), 80);
    return;
  }
  fake.emit(DISCORD_ID, "state", discordState());
  if (d.mode === "friend" || d.mode === "opened") fake.emit(DISCORD_ID, "voice-alert", voiceAlert());
  if (d.mode === "message") for (const n of notifications()) fake.emit(DISCORD_ID, "notification", n);
  void prev;
}

function applyArc() {
  fake.emit("arc-raiders", "state", arcState());
  for (const ammo of AMMO[s.arc.ammo]) fake.emit("arc-raiders", "raid", arcRaid(ammo));
}

function applyFlare() {
  for (let i = 0; i < 6 && currentPopup(); i++) dropPopup();
  fake.emit("flaresync", "state", flareState());
}

function applyDiver() {
  for (let i = 0; i < 6 && diverPopup(); i++) dropDiverPopup();
  fake.emit("helldivers", "state", diverState(true));
}

function apply(next: Scenario, prev?: Scenario) {
  s = next;
  window.__labHold = s.hold;
  const changed = (k: keyof Scenario) => !prev || JSON.stringify(prev[k]) !== JSON.stringify(next[k]);
  const settingsChanged = changed("islands") || changed("skins") || changed("lite");
  if (prev && changed("lang")) fake.emit(UI_ID, "lang", { lang: s.lang });
  if (settingsChanged) fake.emit(UI_ID, "settings", uiSettings());
  if (changed("discord") || changed("lang")) applyDiscord(prev);
  if (changed("arc") || changed("lang")) applyArc();
  if (changed("flare") || changed("lang")) applyFlare();
  if (changed("edgeplay") || changed("lang")) fake.emit("edgeplay", "changed", playState());
  if (changed("diver") || changed("lang")) applyDiver();
  if (changed("fin") || changed("lang")) fake.emit("jellyfin", "state", finState());
  if (changed("captuwured") || changed("lang")) applyCaptuwured();
  setTestScenario(s);
}

// ---------- the islands alone ----------

/** `screen.html?strip`: only the islands, as App draws them (same probes, same host, same Edges and size), without the
 *  dock and the views: what the contact sheet shows for every case that does not need what is around the islands. */
const STRIP = new URLSearchParams(location.search).has("strip");

function Strip() {
  const status = useHubStatus();
  const { openable } = useModules();
  const addons = useAllAddons();
  const live = status === "online" ? openable.filter((m) => !m.hubModule || hub.hasModule(m.hubModule)) : [];
  const go = () => {};
  return (
    <div class="shell">
      <IslandProbes modules={live} addons={addons} go={go} />
      <IslandHost active={s.active} legacy={live} addons={addons} go={go} />
    </div>
  );
}

// ---------- start, as main.tsx ----------

function size() {
  const portrait = s.orientation === "portrait";
  document.documentElement.style.setProperty("--lab-w", portrait ? "720px" : "2560px");
  document.documentElement.style.setProperty("--lab-h", portrait ? "2560px" : "720px");
}

async function main() {
  try {
    localStorage.setItem("raidtech:module", JSON.stringify(s.active));
    localStorage.setItem("raidtech:lang", JSON.stringify(s.lang));
  } catch {
    /* no storage */
  }
  document.documentElement.lang = s.lang;
  window.__labHold = s.hold;
  size();
  installSdk();
  syncDockLayout();
  syncLite();
  syncIslandSettings();
  startPackages();
  // Hello: the language, the modules, online (the stores ask for their state).
  const { setLang } = await import("../../apps/widget/src/i18n.ts");
  setLang(s.lang);
  hub.connect();
  // The Store's list is in (names for the Edges) before the Edges register, as when their scripts load.
  await new Promise((r) => setTimeout(r, 20));
  await import("../../modules/discord/view.ts");
  await import("../../modules/arc-raiders/view.ts");
  await import("../../modules/flaresync/view.ts");
  await import("../../modules/edgeplay/view.ts");
  await import("../../modules/helldivers/view.ts");
  await import("../../modules/jellyfin/view.ts");
  await import("../../modules/captuwured/view.ts");
  if (made()) registerTestEdges();
  setTestScenario(s);
  render(STRIP ? <Strip /> : <App />, document.getElementById("app")!);
  // Once every Edge's store listens and has its first answer: push the scenario's events (join, messages, magazine…).
  const stores: [string, string][] = [
    [DISCORD_ID, "state"],
    ["arc-raiders", "raid"],
    ["flaresync", "state"],
    ["edgeplay", "changed"],
    ["helldivers", "state"],
    ["jellyfin", "state"],
    ["captuwured", "saved"],
  ];
  const t0 = Date.now();
  await new Promise<void>((done) => {
    const check = () => (stores.every(([m, e]) => fake.listening(m, e)) || Date.now() - t0 > 5000 ? done() : setTimeout(check, 30));
    check();
  });
  await new Promise((r) => setTimeout(r, 80));
  apply(s);
  // For the contact sheet's picture: the scenario is in (a join's second step included).
  setTimeout(() => ((window as unknown as { __labReady: boolean }).__labReady = true), 400);
  window.addEventListener("message", (e) => {
    if (e.data?.type !== "lab-scenario") return;
    const next = e.data.scenario as Scenario;
    if (next.active !== s.active || next.orientation !== s.orientation || next.test.on !== s.test.on || next.legacy !== s.legacy) {
      location.hash = encodeURIComponent(JSON.stringify(next));
      location.reload();
      return;
    }
    apply(next, s);
  });
  window.addEventListener("message", (e) => e.data?.type === "lab-replay" && apply(s, undefined));
  parent.postMessage({ type: "lab-ready" }, "*");
}

void main();
