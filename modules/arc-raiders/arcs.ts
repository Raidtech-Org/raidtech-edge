// The ARC: kind, threat, weak point, XP, the maps they roam and what they drop. Static data from RaidTheory's
// arcraiders-data (bots.json, MIT, https://github.com/RaidTheory/arcraiders-data and https://arctracker.io),
// copied in December 2026; French names from the game's own item names ("Réacteur de Reine" → Reine), French kinds
// and weak points written here. Shared by RaiderFlare (an ARC sheet per map) and FlareSync ("Where to find").
//
// `maps`: RaiderFlare's map ids. Bosses roam no map of their own: they come with a map condition (`condition`, its
// English name). `codes`: the code names ArcTracker's item list gives the ARC (mechanics.classification.dropEnemy).
// `drops`: ArcTracker item ids. ARC newer than the data (Bully, Skulker…) are not here: FlareSync names them from
// their parts, without a sheet.

export type ArcThreat = "low" | "moderate" | "high" | "critical" | "extreme";
export type Txt = { en: string; fr: string };

export interface ArcUnit {
  id: string;
  name: Txt;
  kind: Txt;
  threat: ArcThreat;
  weakness: Txt;
  destroyXp: number;
  lootXp: number;
  maps: string[];
  boss?: true;
  condition?: string;
  codes: string[];
  drops: string[];
}

export const THREATS: Record<ArcThreat, Txt> = {
  low: { en: "Low", fr: "Faible" },
  moderate: { en: "Moderate", fr: "Modérée" },
  high: { en: "High", fr: "Élevée" },
  critical: { en: "Critical", fr: "Critique" },
  extreme: { en: "Extreme", fr: "Extrême" },
};
export const THREAT_RANK: Record<ArcThreat, number> = { low: 0, moderate: 1, high: 2, critical: 3, extreme: 4 };

const ALL = ["dam-battleground", "the-spaceport", "blue-gate", "buried-city", "stella-montis"];
const SURFACE = ["dam-battleground", "the-spaceport", "blue-gate", "buried-city"];

export const ARCS: ArcUnit[] = [
  {
    id: "arc_bastion", name: { en: "Bastion", fr: "Bastion" }, kind: { en: "Heavy assault", fr: "Assaut lourd" }, threat: "critical",
    weakness: { en: "Destroy the canister on its back to expose its weak point.", fr: "Détruis la cartouche sur son dos pour exposer son point faible." },
    destroyXp: 500, lootXp: 250, maps: ALL, codes: ["Chonk"],
    drops: ["arc_alloy", "arc_powercell", "arc_motion_core", "arc_circuitry", "bastion_cell"],
  },
  {
    id: "arc_bombardier", name: { en: "Bombardier", fr: "Bombardier" }, kind: { en: "Heavy artillery", fr: "Artillerie lourde" }, threat: "critical",
    weakness: { en: "Shooting the yellow canister on its back hits its core directly.", fr: "Tirer sur la cartouche jaune à l'arrière touche directement son noyau." },
    destroyXp: 500, lootXp: 300, maps: SURFACE, codes: ["Monk"],
    drops: ["arc_alloy", "advanced_arc_powercell", "bombardier_cell", "launcher_ammo"],
  },
  {
    id: "arc_fireball", name: { en: "Fireball", fr: "Bolide" }, kind: { en: "Area denial", fr: "Interdiction de zone" }, threat: "high",
    weakness: { en: "Its core shows while it uses the flamethrower.", fr: "Son noyau est exposé quand il utilise le lance-flammes." },
    destroyXp: 100, lootXp: 100, maps: ALL, codes: ["Fireball"],
    drops: ["arc_alloy", "arc_powercell", "fireball_burner"],
  },
  {
    id: "arc_hornet", name: { en: "Hornet", fr: "Frelon" }, kind: { en: "Medium drone", fr: "Drone moyen" }, threat: "high",
    weakness: { en: "Unarmored rear thrusters.", fr: "Propulseurs arrière sans blindage." },
    destroyXp: 150, lootXp: 250, maps: SURFACE, codes: ["Hornet"],
    drops: ["arc_alloy", "arc_powercell", "hornet_driver", "simple_gun_parts", "medium_ammo"],
  },
  {
    id: "arc_leaper", name: { en: "Leaper", fr: "Bondisseur" }, kind: { en: "Siege engine", fr: "Engin de siège" }, threat: "critical",
    weakness: { en: "Fire works best; you can also shoot its eye.", fr: "Le feu est le plus efficace ; tu peux aussi viser son œil." },
    destroyXp: 500, lootXp: 500, maps: SURFACE, codes: [],
    drops: ["advanced_arc_powercell", "arc_alloy", "arc_circuitry", "arc_flex_rubber", "arc_motion_core", "arc_performance_steel", "arc_powercell", "explosive_compound", "leaper_pulse_unit", "mechanical_components"],
  },
  {
    id: "arc_matriarch", name: { en: "Matriarch", fr: "Matriarche" }, kind: { en: "Boss", fr: "Boss" }, threat: "extreme",
    weakness: {
      en: "Its glowing core, open while it attacks; the leg joints and the red areas on its crown too.",
      fr: "Son noyau lumineux, exposé quand elle attaque ; les articulations des pattes et les zones rouges de sa couronne aussi.",
    },
    destroyXp: 1000, lootXp: 500, maps: [], boss: true, condition: "Matriarch", codes: ["Spearmint"],
    drops: ["arc_alloy", "arc_circuitry", "arc_performance_steel", "advanced_arc_powercell", "arc_flex_rubber", "arc_synthetic_resin", "magnetic_accelerator", "matriarch_reactor"],
  },
  {
    id: "arc_pop", name: { en: "Pop", fr: "Pop" }, kind: { en: "Explosive", fr: "Explosif" }, threat: "moderate",
    weakness: { en: "Just shoot it.", fr: "Il suffit de tirer dessus." },
    destroyXp: 50, lootXp: 100, maps: ALL, codes: ["Pop"],
    drops: ["arc_alloy", "arc_powercell", "arc_thermo_lining", "crude_explosives", "pop_trigger"],
  },
  {
    id: "arc_rocketeer", name: { en: "Rocketeer", fr: "Artificier" }, kind: { en: "Flying artillery", fr: "Artillerie volante" }, threat: "critical",
    weakness: { en: "Destroy two thrusters, or shoot its core underneath.", fr: "Détruis deux propulseurs, ou vise son noyau, en dessous." },
    destroyXp: 500, lootXp: 500, maps: SURFACE, codes: ["Rocketeer"],
    drops: ["arc_alloy", "arc_powercell", "arc_motion_core", "arc_circuitry", "advanced_arc_powercell", "heavy_gun_parts", "rocketeer_driver", "heavy_ammo"],
  },
  {
    id: "arc_sentinel", name: { en: "Sentinel", fr: "Sentinelle" }, kind: { en: "Sniper turret", fr: "Tourelle de précision" }, threat: "high",
    weakness: { en: "Its yellow unarmored canister is the target.", fr: "Sa cartouche jaune sans blindage est la cible." },
    destroyXp: 200, lootXp: 300, maps: SURFACE, codes: ["Sniper"],
    drops: ["arc_alloy", "arc_powercell", "arc_coolant", "arc_synthetic_resin", "arc_thermo_lining", "arc_motion_core", "sentinel_firing_core", "heavy_ammo"],
  },
  {
    id: "arc_shredder", name: { en: "Shredder", fr: "Déchiqueteuse" }, kind: { en: "Area denial", fr: "Interdiction de zone" }, threat: "high",
    weakness: { en: "The bar of eyes on its head; the orange core between its plates too.", fr: "La barre d'yeux sur sa tête ; le noyau orange entre ses plaques aussi." },
    destroyXp: 200, lootXp: 250, maps: ["stella-montis"], codes: [],
    drops: ["arc_alloy", "arc_powercell", "shredder_gyro", "shotgun_ammo"],
  },
  {
    id: "arc_snitch", name: { en: "Snitch", fr: "Mouchard" }, kind: { en: "Scout drone", fr: "Drone éclaireur" }, threat: "moderate",
    weakness: { en: "Thrusters, or the plating underneath.", fr: "Les propulseurs, ou le blindage du dessous." },
    destroyXp: 100, lootXp: 200, maps: SURFACE, codes: [],
    drops: ["arc_alloy", "arc_powercell", "arc_synthetic_resin", "sensors", "snitch_scanner"],
  },
  {
    id: "arc_spotter", name: { en: "Spotter", fr: "Observateur" }, kind: { en: "Scout drone", fr: "Drone éclaireur" }, threat: "high",
    weakness: { en: "Unarmored thrusters.", fr: "Propulseurs sans blindage." },
    destroyXp: 100, lootXp: 200, maps: SURFACE, codes: ["Pinger"],
    drops: ["spotter_relay", "arc_alloy", "arc_powercell", "sensors"],
  },
  {
    id: "arc_surveyor", name: { en: "Surveyor", fr: "Guetteur" }, kind: { en: "Reconnaissance", fr: "Reconnaissance" }, threat: "low",
    weakness: { en: "Its energy core shows while it beams blue into the sky.", fr: "Son noyau d'énergie est exposé quand il projette son rayon bleu dans le ciel." },
    destroyXp: 200, lootXp: 300, maps: SURFACE, codes: ["Rollbot"],
    drops: ["arc_alloy", "arc_powercell", "arc_motion_core", "arc_circuitry", "surveyor_vault"],
  },
  {
    id: "arc_the_queen", name: { en: "Queen", fr: "Reine" }, kind: { en: "Boss", fr: "Boss" }, threat: "extreme",
    weakness: { en: "The yellow joints of her legs; her core opens while she fires the laser.", fr: "Les articulations jaunes de ses pattes ; son noyau s'ouvre quand elle tire au laser." },
    destroyXp: 1000, lootXp: 1000, maps: [], boss: true, condition: "Harvester", codes: ["Peppermint"],
    drops: [
      "arc_alloy", "advanced_arc_powercell", "arc_motion_core", "arc_circuitry", "arc_coolant", "arc_flex_rubber", "arc_thermo_lining",
      "arc_synthetic_resin", "arc_performance_steel", "advanced_mechanical_components", "advanced_electrical_components", "complex_gun_parts", "magnetic_accelerator", "queen_reactor",
    ],
  },
  {
    id: "arc_tick", name: { en: "Tick", fr: "Tique" }, kind: { en: "Ambush predator", fr: "Prédateur embusqué" }, threat: "moderate",
    weakness: { en: "Just shoot it; one melee hit kills it too.", fr: "Il suffit de tirer dessus ; un coup de mêlée l'achève aussi." },
    destroyXp: 50, lootXp: 100, maps: ALL, codes: ["Tick"],
    drops: ["arc_alloy", "tick_pod"],
  },
  {
    id: "arc_turret", name: { en: "Turret", fr: "Tourelle" }, kind: { en: "Defense system", fr: "Système de défense" }, threat: "moderate",
    weakness: { en: "Unarmored: shooting it is enough.", fr: "Sans blindage : il suffit de tirer dessus." },
    destroyXp: 100, lootXp: 200, maps: ALL, codes: [],
    drops: ["arc_alloy", "light_ammo", "simple_gun_parts"],
  },
  {
    id: "arc_wasp", name: { en: "Wasp", fr: "Guêpe" }, kind: { en: "Flying drone", fr: "Drone volant" }, threat: "moderate",
    weakness: { en: "Unarmored thrusters.", fr: "Propulseurs sans blindage." },
    destroyXp: 100, lootXp: 200, maps: SURFACE, codes: ["Wasp"],
    drops: ["arc_alloy", "arc_powercell", "wasp_driver", "light_ammo"],
  },
];

/** The ARC on a map: its own, plus the bosses whose condition is on (`conditions`: English names). */
export function arcsOn(mapId: string, conditions: Iterable<string> = []): ArcUnit[] {
  const on = new Set(conditions);
  return ARCS.filter((a) => a.maps.includes(mapId) || (a.condition !== undefined && on.has(a.condition)))
    .sort((a, b) => THREAT_RANK[b.threat] - THREAT_RANK[a.threat] || a.name.en.localeCompare(b.name.en));
}

/** ArcTracker's code name for an ARC ("Chonk") → its entry. */
export const arcByCode = (code: string) => ARCS.find((a) => a.codes.includes(code));

/** The ARC that drop an item, easiest first. */
export const arcsDropping = (itemId: string) =>
  ARCS.filter((a) => a.drops.includes(itemId)).sort((a, b) => THREAT_RANK[a.threat] - THREAT_RANK[b.threat] || a.destroyXp - b.destroyXp);
