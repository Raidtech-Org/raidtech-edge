// The game's pictures shipped with RaiderFlare (art/, made by modules/tools/game-art.ps1 from Teralix42's
// ArcRaidersAssets): ARC photos and ping silhouettes, map and map condition illustrations.
import { HUB_HTTP } from "../../apps/widget/src/hub.ts";
import { ARC_ID } from "./types.ts";

const base = `${HUB_HTTP}/m/${ARC_ID}/art`;

/** Our 7 maps have an illustration. */
const MAPS = new Set(["dam-battleground", "the-spaceport", "buried-city", "blue-gate", "stella-montis", "riven-tides", "pendola-pass"]);

/** Map condition (English name, as Embark sends it) → its illustration. Variants share their family's picture. */
const CONDITIONS: Record<string, string> = {
  "Bird City": "birdcity",
  Beachcombing: "buriedtreasure",
  Sandcombing: "buriedtreasure",
  "Sifting for Trinkets": "buriedtreasure",
  "Cold Snap": "coldsnap",
  "Electromagnetic Storm": "electromagneticstorm",
  "Close Scrutiny": "extractor",
  "ARC Operation: Close Scrutiny": "extractor",
  "ARC Frigate": "frigate",
  Frigate: "frigate",
  Harvester: "harvester",
  "Hidden Bunker": "hiddenbunker",
  "Husk Graveyard": "huskgraveyard",
  "Launch Tower Loot": "launchtowerloot",
  "Locked Gate": "lockedgate",
  "Lush Blooms": "lushblooms",
  "Night Raid": "nightraid",
  "Prospecting Probes": "prospectingprobes",
  Redirection: "redirection",
  "Lost in Transit": "redirection",
  "Special Delivery": "redirection",
  Matriarch: "spearmint",
  Hurricane: "turbulence",
  Derecho: "turbulence",
  "High Winds": "turbulence",
  Windswept: "turbulence",
  "Uncovered Caches": "uncoveredcaches",
};

export const arcPhoto = (arcId: string) => `${base}/arc/${arcId}.jpg`;
export const arcPing = (arcId: string) => `${base}/ping/${arcId}.png`;
export const mapArt = (mapId: string) => (MAPS.has(mapId) ? `${base}/map/${mapId}.jpg` : undefined);
/** The in-game map, whole (2560 px wide). */
export const fullMap = (mapId: string) => (MAPS.has(mapId) ? `${base}/full/${mapId}.jpg` : undefined);
export const conditionArt = (name: string) => (CONDITIONS[name] ? `${base}/cond/${CONDITIONS[name]}.jpg` : undefined);
