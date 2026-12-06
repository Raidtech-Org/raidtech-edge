export const EDGEPLAY_ID = "edgeplay";

export type Source =
  | "steam"
  | "epic"
  | "battlenet"
  | "riot"
  | "ubisoft"
  | "gog"
  | "rockstar"
  | "ea"
  | "xbox"
  | "rsi"
  | "roblox"
  | "hoyoplay"
  | "amazon"
  | "minecraft"
  | "prism"
  | "polymc"
  | "atlauncher";

/** Minecraft and its launchers: their instances are not store games (no store art for them). */
export const MINECRAFT_SOURCES: ReadonlySet<Source> = new Set(["minecraft", "prism", "polymc", "atlauncher"]);

/** The launcher's own name, shown on a game's sheet. */
export const SOURCE_NAMES: Record<Source, string> = {
  steam: "Steam",
  epic: "Epic Games",
  battlenet: "Battle.net",
  riot: "Riot Client",
  ubisoft: "Ubisoft Connect",
  gog: "GOG",
  rockstar: "Rockstar Games",
  ea: "EA app",
  xbox: "Xbox",
  rsi: "RSI Launcher",
  roblox: "Roblox",
  hoyoplay: "HoYoPlay",
  amazon: "Amazon Games",
  minecraft: "Minecraft Launcher",
  prism: "Prism Launcher",
  polymc: "PolyMC",
  atlauncher: "ATLauncher",
};

/** A program the hub starts itself (launchers that have no URI for one game). */
export interface Exec {
  file: string; // absolute
  args: string[];
  cwd?: string;
}
export type SortBy = "recent" | "playtime" | "name";

export type ViewId = "featured" | "grid" | "shelf" | "carousel" | "list" | "cartridges" | "horizon" | "moons";
export const VIEW_IDS: readonly ViewId[] = ["featured", "grid", "shelf", "carousel", "list", "cartridges", "horizon", "moons"];

/** A game as the PC side finds it. Art values are absolute file paths. */
export interface Game {
  id: string; // "<source>:<the launcher's own id>", e.g. "steam:<appid>", "epic:<AppName>", "riot:valorant.live"
  source: Source;
  name: string;
  sizeOnDisk: number; // bytes
  lastPlayed?: number; // ms since epoch
  playtimeMin?: number;
  updatePending: boolean;
  installDir: string; // absolute
  /** How to start it: a launcher URI opened like the shell does, or a program the hub runs. One of them is set. */
  launch?: string;
  exec?: Exec;
  art: { cover?: string; hero?: string; logo?: string; header?: string };
  steamFavorite?: boolean;
  steamHidden?: boolean;
  tool?: boolean;
}

/** What the Edge gets. Art values are hub URLs (/m/edgeplay/art/<key>.<ext>). */
export interface GameView {
  id: string;
  source: Source;
  name: string;
  sizeOnDisk: number;
  lastPlayed?: number;
  playtimeMin?: number;
  updatePending: boolean;
  favorite: boolean;
  hidden: boolean;
  cover?: string;
  hero?: string;
  logo?: string;
  header?: string;
}

export interface Running {
  id: string;
  since: number;
}

export interface EdgePlayState {
  games: GameView[];
  sort: SortBy;
  view: ViewId;
  animations: boolean;
  /** Buttons drawn as console keys instead of the clean outline. */
  consoleKeys: boolean;
  running: Running | null;
  scannedAt: number;
}
