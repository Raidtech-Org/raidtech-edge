// The 24 ARC: how they move, how tough they are, where they spawn (and under which map conditions more of them, or
// only then), what they drop, how far they spot you, their weak point. Facts read on arctracker.io/arc (December
// 2026; names in French as the site gives them) and RaidTheory's arcraiders-data (bots.json, MIT: the XP and the weak
// points of the 17 ARC it has, https://github.com/RaidTheory/arcraiders-data). Weak points are written here in our
// own words. Shared by RaiderFlare (the ARC on each map) and FlareSync ("Where to find").
//
// `spawns`: RaiderFlare's map ids; `sites`: spawn sites (plus `escort` more escorting other ARC); `more`: map conditions
// (English names, as RaiderFlare's events) that bring more of them; `only`: they spawn there only during these.
// `codes`: the code names ArcTracker's item list gives the ARC (mechanics.classification.dropEnemy).
// `drops`: ArcTracker item ids. `rank`: 1 = toughest of the 24.

export type ArcMove = "flying" | "ground" | "stationary" | "boss";
export type ArcTough = "fragile" | "light" | "sturdy" | "heavy" | "boss";
export type Txt = { en: string; fr: string };

export interface ArcSpawn { map: string; sites?: number; escort?: number; more?: string[]; only?: string[] }
export interface ArcUnit {
  id: string;
  name: Txt;
  move: ArcMove;
  tough: ArcTough;
  rank: number;
  /** Metres from which it spots a Raider. */
  spot?: number;
  /** The frame's health in the game's files (armor plates and parts have their own): see FRAME_HP. */
  hp?: number;
  weakness?: Txt;
  destroyXp?: number;
  lootXp?: number;
  spawns: ArcSpawn[];
  codes: string[];
  drops: string[];
}

export const TOTAL_ARC = 24;
export const MOVES: Record<ArcMove, Txt> = {
  flying: { en: "Flying", fr: "Volante" },
  ground: { en: "Ground", fr: "Terrestre" },
  stationary: { en: "Stationary", fr: "Stationnaire" },
  boss: { en: "Boss", fr: "Boss" },
};
export const TOUGHNESS: Record<ArcTough, Txt> = {
  fragile: { en: "Fragile", fr: "Fragile" },
  light: { en: "Light", fr: "Légère" },
  sturdy: { en: "Sturdy", fr: "Robuste" },
  heavy: { en: "Heavy", fr: "Lourde" },
  boss: { en: "Boss", fr: "Boss" },
};
export const TOUGH_RANK: Record<ArcTough, number> = { fragile: 0, light: 1, sturdy: 2, heavy: 3, boss: 4 };

const MARKED: Txt = { en: "The game marks a weak point on it.", fr: "Le jeu indique un point faible sur elle." };

/**
 * Frame health by ARC, from the game's balancing files (game 2.8.0) as Teralix42's ArcRaidersAssets lists them
 * (Stats/ARC, https://github.com/Teralix42/ArcRaidersAssets). Set on ARCS below.
 */
const FRAME_HP: Record<string, number> = {
  "arc-turbine": 4000, vaporizer: 1500, rocketeer: 1100, firefly: 200, hornet: 200, snitch: 158, wasp: 110, spotter: 80,
  bully: 3000, bombardier: 2670, bastion: 2050, leaper: 1100, shredder: 385, "arc-surveyor": 257, skulker: 230, comet: 150,
  fireball: 20, pop: 20, tick: 10, hydra: 1050, sentinel: 300, turret: 80, matriarch: 23100, queen: 23100,
};

export const ARCS: ArcUnit[] = ([
  // ---- flying ----
  {
    id: "arc-turbine", name: { en: "ARC Turbine", fr: "Turbine ARC" }, move: "flying", tough: "heavy", rank: 3, spot: 75,
    weakness: { en: "Its armor opens when it lands to start its turbine: hit the machinery then.", fr: "Son blindage s'ouvre quand elle se pose pour lancer sa turbine : vise la mécanique à ce moment-là." },
    spawns: [{ map: "the-spaceport", sites: 12 }, { map: "blue-gate", sites: 11 }, { map: "dam-battleground", sites: 11 }, { map: "riven-tides", sites: 9 }, { map: "buried-city", sites: 8 }, { map: "pendola-pass", sites: 6 }],
    codes: ["Monolith"],
    drops: ["turbine_compressor", "advanced_arc_powercell", "arc_coolant", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "arc_synthetic_resin", "arc_thermo_lining", "launcher_ammo", "medium_gun_parts", "arc_alloy", "arc_powercell"],
  },
  {
    id: "vaporizer", name: { en: "Vaporizer", fr: "Vaporisateur" }, move: "flying", tough: "heavy", rank: 7, spot: 150, weakness: MARKED,
    spawns: [
      { map: "the-spaceport", sites: 8, escort: 6, more: ["Hurricane"] }, { map: "blue-gate", sites: 7, escort: 7, more: ["Night Raid", "Hurricane"] },
      { map: "riven-tides", sites: 6, escort: 1, more: ["Night Raid"] }, { map: "dam-battleground", sites: 5, escort: 6 },
      { map: "buried-city", sites: 2, escort: 6, more: ["Night Raid"] }, { map: "stella-montis", sites: 1 },
    ],
    codes: ["LaserRocketeer"],
    drops: ["vaporizer_regulator", "advanced_arc_powercell", "arc_circuitry", "arc_flex_rubber", "energy_clip", "heavy_gun_parts", "arc_alloy", "electrical_components", "arc_powercell"],
  },
  {
    id: "rocketeer", name: { en: "Rocketeer", fr: "Artificier" }, move: "flying", tough: "heavy", rank: 8, spot: 150,
    weakness: { en: "Destroy two thrusters, or shoot its core underneath.", fr: "Détruis deux propulseurs, ou vise son noyau, en dessous." },
    destroyXp: 500, lootXp: 500,
    spawns: [
      { map: "dam-battleground", sites: 22, more: ["Night Raid", "Hurricane"] }, { map: "the-spaceport", sites: 19, more: ["Hurricane"] },
      { map: "blue-gate", sites: 12, more: ["Night Raid", "Hurricane"] }, { map: "riven-tides", sites: 8, more: ["Night Raid"] }, { map: "buried-city", sites: 6, more: ["Night Raid"] },
    ],
    codes: ["Rocketeer"],
    drops: ["rocketeer_driver", "advanced_arc_powercell", "arc_circuitry", "arc_motion_core", "heavy_gun_parts", "launcher_ammo", "arc_alloy", "electrical_components", "arc_powercell"],
  },
  {
    id: "firefly", name: { en: "Firefly", fr: "Luciole" }, move: "flying", tough: "light", rank: 15, spot: 65,
    weakness: { en: "Its flamethrower's fuel tank: one good shot makes it blow up.", fr: "Le réservoir de son lance-flammes : un tir bien placé la fait exploser." },
    spawns: [
      { map: "the-spaceport", sites: 55, escort: 22, more: ["Hurricane", "Night Raid"] }, { map: "blue-gate", sites: 46, escort: 24, more: ["Hurricane", "Night Raid"] },
      { map: "dam-battleground", sites: 31, escort: 25, more: ["Hurricane"] }, { map: "buried-city", sites: 22, escort: 14, more: ["Hurricane", "Night Raid"] },
      { map: "riven-tides", sites: 13, escort: 14 }, { map: "pendola-pass", sites: 8, escort: 1 }, { map: "stella-montis", sites: 5, escort: 2, more: ["Night Raid"] },
    ],
    codes: [],
    drops: ["arc_synthetic_resin", "firefly_burner", "synthesized_fuel", "arc_alloy", "simple_gun_parts", "arc_powercell", "chemicals"],
  },
  {
    id: "hornet", name: { en: "Hornet", fr: "Frelon" }, move: "flying", tough: "light", rank: 15, spot: 65,
    weakness: { en: "Unarmored rear thrusters.", fr: "Propulseurs arrière sans blindage." },
    destroyXp: 150, lootXp: 250,
    spawns: [
      { map: "the-spaceport", sites: 62, escort: 32, more: ["Hurricane", "Night Raid"] }, { map: "dam-battleground", sites: 42, escort: 37, more: ["Hurricane"] },
      { map: "blue-gate", sites: 27, escort: 45, more: ["Hurricane", "Night Raid"] }, { map: "buried-city", sites: 20, escort: 22, more: ["Night Raid", "Hurricane"] },
      { map: "riven-tides", sites: 17, escort: 13 }, { map: "pendola-pass", sites: 16, escort: 13, more: ["Night Raid"] }, { map: "stella-montis", sites: 2, escort: 4, more: ["Night Raid"] },
    ],
    codes: ["Hornet"],
    drops: ["arc_performance_steel", "arc_synthetic_resin", "hornet_driver", "arc_alloy", "simple_gun_parts", "arc_powercell", "damaged_hornet_driver", "medium_ammo"],
  },
  {
    id: "snitch", name: { en: "Snitch", fr: "Mouchard" }, move: "flying", tough: "light", rank: 17, spot: 100,
    weakness: { en: "Thrusters, or the plating underneath.", fr: "Les propulseurs, ou le blindage du dessous." },
    destroyXp: 100, lootXp: 200,
    spawns: [
      { map: "dam-battleground", sites: 14, more: ["Hurricane", "Night Raid"] }, { map: "the-spaceport", sites: 12, more: ["Hurricane"] }, { map: "blue-gate", sites: 10, more: ["Hurricane"] },
      { map: "buried-city", sites: 9, more: ["Hurricane"] }, { map: "pendola-pass", sites: 6, more: ["Night Raid"] }, { map: "riven-tides", sites: 3 },
    ],
    codes: [],
    drops: ["arc_synthetic_resin", "arc_thermo_lining", "sensors", "arc_alloy", "snitch_scanner", "arc_powercell"],
  },
  {
    id: "wasp", name: { en: "Wasp", fr: "Guêpe" }, move: "flying", tough: "light", rank: 19, spot: 65,
    weakness: { en: "Unarmored thrusters.", fr: "Propulseurs sans blindage." },
    destroyXp: 100, lootXp: 200,
    spawns: [
      { map: "dam-battleground", sites: 20, escort: 62, more: ["Hurricane", "Night Raid"] }, { map: "pendola-pass", sites: 12, escort: 21 }, { map: "riven-tides", sites: 8, escort: 23 },
      { map: "the-spaceport", sites: 6, escort: 58, more: ["Hurricane"] }, { map: "buried-city", sites: 4, escort: 30 }, { map: "blue-gate", sites: 3, escort: 48 }, { map: "stella-montis", sites: 1, escort: 5 },
    ],
    codes: ["Wasp"],
    drops: ["arc_synthetic_resin", "arc_thermo_lining", "wasp_driver", "arc_alloy", "simple_gun_parts", "arc_powercell", "damaged_wasp_driver", "light_ammo"],
  },
  {
    id: "spotter", name: { en: "Spotter", fr: "Observateur" }, move: "flying", tough: "light", rank: 20, spot: 80,
    weakness: { en: "Unarmored thrusters.", fr: "Propulseurs sans blindage." },
    destroyXp: 100, lootXp: 200,
    spawns: [], // no fixed spawn: it comes with other ARC
    codes: ["Pinger"],
    drops: ["arc_synthetic_resin", "arc_thermo_lining", "sensors", "arc_alloy", "spotter_relay", "arc_powercell"],
  },
  // ---- ground ----
  {
    id: "bully", name: { en: "Bully", fr: "Brute" }, move: "ground", tough: "heavy", rank: 4, spot: 150,
    weakness: { en: "It charges: tight passages and uneven ground slow it down.", fr: "Elle charge : les passages étroits et le terrain accidenté la freinent." },
    spawns: [{ map: "pendola-pass", sites: 8 }],
    codes: ["Tarragon"],
    drops: ["bully_fragmenter", "arc_alloy", "arc_powercell"],
  },
  {
    id: "bombardier", name: { en: "Bombardier", fr: "Bombardier" }, move: "ground", tough: "heavy", rank: 5, spot: 60,
    weakness: { en: "Shooting the yellow canister on its back hits its core directly.", fr: "Tirer sur la cartouche jaune à l'arrière touche directement son noyau." },
    destroyXp: 500, lootXp: 300,
    spawns: [
      { map: "blue-gate", sites: 8, more: ["Hurricane"] }, { map: "the-spaceport", sites: 8, more: ["Hurricane", "Night Raid"] }, { map: "dam-battleground", sites: 5, more: ["Hurricane"] },
      { map: "riven-tides", sites: 5, more: ["Night Raid"] }, { map: "pendola-pass", sites: 4 }, { map: "buried-city", sites: 3 },
    ],
    codes: ["Monk"],
    drops: ["bombardier_cell", "advanced_arc_powercell", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "heavy_gun_parts", "launcher_ammo", "arc_alloy", "mechanical_components", "arc_powercell"],
  },
  {
    id: "bastion", name: { en: "Bastion", fr: "Bastion" }, move: "ground", tough: "heavy", rank: 6, spot: 60,
    weakness: { en: "Destroy the canister on its back to expose its weak point.", fr: "Détruis la cartouche sur son dos pour exposer son point faible." },
    destroyXp: 500, lootXp: 250,
    spawns: [
      { map: "dam-battleground", sites: 9, more: ["Hurricane"] }, { map: "the-spaceport", sites: 9, more: ["Hurricane"] }, { map: "buried-city", sites: 6, more: ["Night Raid"] },
      { map: "blue-gate", sites: 5, more: ["Hurricane"] }, { map: "riven-tides", sites: 5, more: ["Night Raid"] }, { map: "pendola-pass", sites: 4 }, { map: "stella-montis", sites: 1 },
    ],
    codes: ["Chonk"],
    drops: ["bastion_cell", "advanced_arc_powercell", "arc_circuitry", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "medium_gun_parts", "arc_alloy", "mechanical_components", "arc_powercell", "medium_ammo"],
  },
  {
    id: "leaper", name: { en: "Leaper", fr: "Bondisseur" }, move: "ground", tough: "heavy", rank: 8, spot: 100,
    weakness: { en: "Fire works best; you can also shoot its eye.", fr: "Le feu est le plus efficace ; tu peux aussi viser son œil." },
    destroyXp: 500, lootXp: 500,
    spawns: [
      { map: "blue-gate", sites: 12, more: ["Hurricane"] }, { map: "dam-battleground", sites: 12, more: ["Hurricane", "Night Raid"] }, { map: "buried-city", sites: 6 },
      { map: "the-spaceport", sites: 6, more: ["Hurricane"] }, { map: "pendola-pass", sites: 5 }, { map: "riven-tides", sites: 3 },
    ],
    codes: [],
    drops: ["leaper_pulse_unit", "advanced_arc_powercell", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "explosive_compound", "arc_alloy", "mechanical_components", "arc_powercell"],
  },
  {
    id: "shredder", name: { en: "Shredder", fr: "Déchiqueteuse" }, move: "ground", tough: "sturdy", rank: 11, spot: 45,
    weakness: { en: "The bar of eyes on its head; the orange core between its plates too.", fr: "La barre d'yeux sur sa tête ; le noyau orange entre ses plaques aussi." },
    destroyXp: 200, lootXp: 250,
    spawns: [
      { map: "stella-montis", sites: 20 }, { map: "buried-city", sites: 12 }, { map: "the-spaceport", sites: 12 }, { map: "dam-battleground", sites: 9 },
      { map: "blue-gate", sites: 8 }, { map: "pendola-pass", sites: 7 }, { map: "riven-tides", sites: 7 },
    ],
    codes: [],
    drops: ["arc_synthetic_resin", "arc_thermo_lining", "shredder_gyro", "arc_alloy", "mechanical_components", "simple_gun_parts", "arc_powercell", "shotgun_ammo"],
  },
  {
    id: "arc-surveyor", name: { en: "ARC Surveyor", fr: "Guetteur ARC" }, move: "ground", tough: "sturdy", rank: 13, spot: 45,
    weakness: { en: "Its energy core shows while it beams blue into the sky.", fr: "Son noyau d'énergie est exposé quand il projette son rayon bleu dans le ciel." },
    destroyXp: 200, lootXp: 300,
    spawns: [
      { map: "blue-gate", sites: 24, more: ["Close Scrutiny"] }, { map: "dam-battleground", sites: 24, more: ["Close Scrutiny"] },
      { map: "buried-city", sites: 18, more: ["Close Scrutiny"] }, { map: "the-spaceport", sites: 17, more: ["Close Scrutiny"] }, { map: "riven-tides", sites: 10 },
    ],
    codes: ["Rollbot"],
    drops: ["advanced_arc_powercell", "arc_circuitry", "arc_coolant", "arc_motion_core", "arc_performance_steel", "sensors", "surveyor_vault", "arc_alloy", "mechanical_components", "arc_powercell", "tactical_mk3_defensive_blueprint", "vita_shot_blueprint", "vita_spray_blueprint"],
  },
  {
    id: "skulker", name: { en: "Skulker", fr: "Rôdeur" }, move: "ground", tough: "light", rank: 14, spot: 45,
    weakness: { en: "It waits in ambush, strikes with its tail and glides away: keep it in sight.", fr: "Il attend en embuscade, frappe avec sa queue puis s'éloigne : garde-le en vue." },
    spawns: [{ map: "pendola-pass", sites: 14 }],
    codes: ["Meerkat"],
    drops: ["skulker_driver", "skulker_targeter", "arc_alloy", "arc_powercell"],
  },
  {
    id: "comet", name: { en: "Comet", fr: "Comète" }, move: "ground", tough: "light", rank: 18, spot: 40,
    weakness: { en: "Its core opens while it charges: drop it before it reaches you, and spread out.", fr: "Son noyau s'ouvre quand elle charge : abats-la avant qu'elle t'atteigne, et ne restez pas groupés." },
    spawns: [
      { map: "the-spaceport", sites: 40, escort: 15, more: ["Hurricane"] }, { map: "blue-gate", sites: 30, escort: 18 }, { map: "buried-city", sites: 25, escort: 12, more: ["Hurricane"] },
      { map: "dam-battleground", sites: 23, escort: 21 }, { map: "riven-tides", sites: 7, escort: 9 }, { map: "pendola-pass", sites: 6, escort: 1 }, { map: "stella-montis", escort: 1 },
    ],
    codes: [],
    drops: ["advanced_arc_powercell", "arc_coolant", "arc_thermo_lining", "comet_igniter", "explosive_compound", "arc_alloy", "crude_explosives", "arc_powercell"],
  },
  {
    id: "fireball", name: { en: "Fireball", fr: "Bolide" }, move: "ground", tough: "fragile", rank: 22, spot: 40,
    weakness: { en: "Its core shows while it uses the flamethrower.", fr: "Son noyau est exposé quand il utilise le lance-flammes." },
    destroyXp: 100, lootXp: 100,
    spawns: [
      { map: "the-spaceport", sites: 33, escort: 19, more: ["Night Raid"] }, { map: "buried-city", sites: 23, escort: 22 }, { map: "dam-battleground", sites: 23, escort: 12, more: ["Night Raid"] },
      { map: "pendola-pass", sites: 18, escort: 10 }, { map: "stella-montis", sites: 17, escort: 14, more: ["Night Raid"] }, { map: "blue-gate", sites: 16, escort: 11, more: ["Night Raid"] }, { map: "riven-tides", sites: 12, escort: 2 },
    ],
    codes: ["Fireball"],
    drops: ["arc_coolant", "arc_thermo_lining", "arc_alloy", "crude_explosives", "fireball_burner", "arc_powercell", "damaged_fireball_burner"],
  },
  {
    id: "pop", name: { en: "Pop", fr: "Pop" }, move: "ground", tough: "fragile", rank: 22,
    weakness: { en: "Just shoot it.", fr: "Il suffit de tirer dessus." },
    destroyXp: 50, lootXp: 100,
    spawns: [
      { map: "the-spaceport", sites: 34, escort: 11 }, { map: "buried-city", sites: 32, escort: 13 }, { map: "dam-battleground", sites: 22, escort: 8, more: ["Night Raid"] },
      { map: "pendola-pass", sites: 20, escort: 8 }, { map: "blue-gate", sites: 17, escort: 7 }, { map: "stella-montis", sites: 14, escort: 17, more: ["Night Raid"] }, { map: "riven-tides", sites: 2, escort: 12 },
    ],
    codes: ["Pop"],
    drops: ["arc_coolant", "arc_thermo_lining", "arc_alloy", "crude_explosives", "pop_trigger", "arc_powercell"],
  },
  {
    id: "tick", name: { en: "Tick", fr: "Tique" }, move: "ground", tough: "fragile", rank: 24, spot: 45,
    weakness: { en: "Just shoot it; one melee hit kills it too.", fr: "Il suffit de tirer dessus ; un coup de mêlée l'achève aussi." },
    destroyXp: 50, lootXp: 100,
    spawns: [
      { map: "pendola-pass", sites: 62 }, { map: "the-spaceport", sites: 42 }, { map: "buried-city", sites: 36, more: ["Night Raid"] }, { map: "dam-battleground", sites: 32, more: ["Night Raid"] },
      { map: "blue-gate", sites: 28, more: ["Night Raid"] }, { map: "stella-montis", sites: 17, more: ["Night Raid"] }, { map: "riven-tides", sites: 15 },
    ],
    codes: ["Tick"],
    drops: ["arc_flex_rubber", "arc_thermo_lining", "arc_alloy", "tick_pod", "arc_powercell", "damaged_tick_pod"],
  },
  // ---- stationary ----
  {
    id: "hydra", name: { en: "Hydra", fr: "Hydre" }, move: "stationary", tough: "heavy", rank: 10, spot: 65,
    weakness: { en: "Thinner plating on its back; it can aim at several Raiders at once.", fr: "Blindage plus mince dans le dos ; elle peut viser plusieurs Raiders à la fois." },
    spawns: [
      { map: "pendola-pass", sites: 8 }, { map: "blue-gate", sites: 1, only: ["ARC Frigate"] }, { map: "buried-city", sites: 1, only: ["ARC Frigate"] },
      { map: "dam-battleground", sites: 1, only: ["ARC Frigate"] }, { map: "the-spaceport", sites: 1, only: ["ARC Frigate"] },
    ],
    codes: [],
    drops: ["arc_alloy", "arc_powercell"],
  },
  {
    id: "sentinel", name: { en: "Sentinel", fr: "Sentinelle" }, move: "stationary", tough: "sturdy", rank: 12, spot: 150,
    weakness: { en: "Its yellow unarmored canister is the target.", fr: "Sa cartouche jaune sans blindage est la cible." },
    destroyXp: 200, lootXp: 300,
    spawns: [
      { map: "the-spaceport", sites: 14, more: ["ARC Frigate"] }, { map: "blue-gate", sites: 13, more: ["ARC Frigate", "Night Raid"] }, { map: "buried-city", sites: 12, more: ["ARC Frigate"] },
      { map: "dam-battleground", sites: 12, more: ["ARC Frigate"] }, { map: "riven-tides", sites: 5 }, { map: "pendola-pass", sites: 3 }, { map: "stella-montis", sites: 1 },
    ],
    codes: ["Sniper"],
    drops: ["advanced_arc_powercell", "arc_coolant", "arc_flex_rubber", "arc_motion_core", "arc_synthetic_resin", "arc_thermo_lining", "medium_gun_parts", "sentinel_firing_core", "arc_alloy", "simple_gun_parts", "arc_powercell", "heavy_ammo"],
  },
  {
    id: "turret", name: { en: "Turret", fr: "Tourelle" }, move: "stationary", tough: "light", rank: 20, spot: 45,
    weakness: { en: "Unarmored: shooting it is enough.", fr: "Sans blindage : il suffit de tirer dessus." },
    destroyXp: 100, lootXp: 200,
    spawns: [
      { map: "stella-montis", sites: 23 }, { map: "the-spaceport", sites: 23, more: ["ARC Frigate"] }, { map: "buried-city", sites: 21, more: ["ARC Frigate", "Night Raid"] },
      { map: "dam-battleground", sites: 19, more: ["Night Raid", "ARC Frigate"] }, { map: "pendola-pass", sites: 16 }, { map: "blue-gate", sites: 15, more: ["ARC Frigate", "Night Raid"] }, { map: "riven-tides", sites: 8 },
    ],
    codes: [],
    drops: ["arc_synthetic_resin", "arc_thermo_lining", "arc_alloy", "simple_gun_parts", "arc_powercell", "light_ammo"],
  },
  // ---- bosses: only while their map condition is on ----
  {
    id: "matriarch", name: { en: "Matriarch", fr: "Matriarche" }, move: "boss", tough: "boss", rank: 1, spot: 60,
    weakness: {
      en: "Its glowing core, open while it attacks; the leg joints and the red areas on its crown too.",
      fr: "Son noyau lumineux, exposé quand elle attaque ; les articulations des pattes et les zones rouges de sa couronne aussi.",
    },
    destroyXp: 1000, lootXp: 500,
    spawns: [
      { map: "the-spaceport", sites: 5, only: ["Matriarch", "Harvester"] }, { map: "riven-tides", sites: 4, only: ["The Queens"] }, { map: "pendola-pass", sites: 3, only: ["Harvester", "Matriarch"] },
      { map: "blue-gate", sites: 2, only: ["Harvester", "Matriarch"] }, { map: "dam-battleground", sites: 1, only: ["Matriarch"] },
    ],
    codes: ["Spearmint"],
    drops: ["matriarch_reactor", "complex_gun_parts", "magnetic_accelerator", "advanced_arc_powercell", "advanced_electrical_components", "advanced_mechanical_components", "arc_circuitry", "arc_coolant", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "arc_synthetic_resin", "arc_thermo_lining", "arc_alloy", "arc_powercell"],
  },
  {
    id: "queen", name: { en: "Queen", fr: "Reine" }, move: "boss", tough: "boss", rank: 1, spot: 60,
    weakness: { en: "The yellow joints of her legs; her core opens while she fires the laser.", fr: "Les articulations jaunes de ses pattes ; son noyau s'ouvre quand elle tire au laser." },
    destroyXp: 1000, lootXp: 1000,
    spawns: [
      { map: "blue-gate", sites: 4, only: ["Harvester", "Matriarch"] }, { map: "riven-tides", sites: 4, only: ["The Queens"] }, { map: "the-spaceport", sites: 4, only: ["Harvester", "Matriarch"] },
      { map: "pendola-pass", sites: 3, only: ["Harvester", "Matriarch"] }, { map: "dam-battleground", sites: 1, only: ["Harvester"] },
    ],
    codes: ["Peppermint"],
    drops: ["queen_reactor", "complex_gun_parts", "magnetic_accelerator", "advanced_arc_powercell", "advanced_electrical_components", "advanced_mechanical_components", "arc_circuitry", "arc_coolant", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "arc_synthetic_resin", "arc_thermo_lining", "arc_alloy", "arc_powercell"],
  },
] satisfies ArcUnit[]).map((a) => ({ ...a, hp: FRAME_HP[a.id] }));

/** An ARC on a map now: where it spawns there, and the conditions on now that bring more of it (`boost`). */
export interface ArcHere { arc: ArcUnit; spawn: ArcSpawn; boost: string[] }

/**
 * The ARC on a map (`conditions`: the English names of the conditions on now): its own ones, plus those that come only
 * with a condition that is on. Toughest first.
 */
export function arcsOn(mapId: string, conditions: Iterable<string> = []): ArcHere[] {
  const on = new Set(conditions);
  const out: ArcHere[] = [];
  for (const arc of ARCS) {
    const spawn = arc.spawns.find((s) => s.map === mapId);
    if (!spawn || (spawn.only && !spawn.only.some((c) => on.has(c)))) continue;
    out.push({ arc, spawn, boost: (spawn.more ?? []).filter((c) => on.has(c)) });
  }
  return out.sort((a, b) => a.arc.rank - b.arc.rank || a.arc.name.en.localeCompare(b.arc.name.en));
}

/** ArcTracker's code name for an ARC ("Chonk") → its entry. */
export const arcByCode = (code: string) => ARCS.find((a) => a.codes.includes(code));

/** The ARC that drop an item, easiest first (the least tough, then the most widespread). */
export const arcsDropping = (itemId: string) => {
  const sites = (a: ArcUnit) => a.spawns.reduce((n, s) => n + (s.only ? 0 : (s.sites ?? 0) + (s.escort ?? 0)), 0);
  return ARCS.filter((a) => a.drops.includes(itemId)).sort((a, b) => b.rank - a.rank || sites(b) - sites(a));
};
