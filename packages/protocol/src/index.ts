/**
 * Wire protocol between the XENEON EDGE widget and the Raidtech Edge Hub (PC companion).
 *
 * Transport: one WebSocket on ws://localhost:HUB_PORT, JSON text frames.
 * The same port also serves a few HTTP resources (e.g. launcher icons).
 *
 *   widget -> hub : RequestMessage   (expects exactly one ResponseMessage with the same id)
 *   hub -> widget : ResponseMessage
 *   hub -> widget : EventMessage     (pushed, no reply)
 *   hub -> widget : HelloMessage     (first frame after connect)
 */

export const PROTOCOL_VERSION = 1;

/** Fixed port. The iCUE manifest must declare it literally, so it is not configurable at runtime. */
export const HUB_PORT = 47821;

export interface ModuleInfo {
  /** Stable id, also used as the routing key in messages (e.g. "launcher"). */
  id: string;
  name: string;
  version: string;
}

/** Interface language, chosen in Raidtech Edge Hub (English by default). */
export type Lang = "en" | "fr";
export const LANGS: Lang[] = ["en", "fr"];

export interface HelloMessage {
  t: "hello";
  protocol: number;
  hubVersion: string;
  modules: ModuleInfo[];
  /** Interface language (absent on hubs older than 0.4.1: English). */
  lang?: Lang;
}

export interface RequestMessage<P = unknown> {
  t: "req";
  /** Client-chosen correlation id. */
  id: number;
  module: string;
  action: string;
  payload?: P;
}

export type ResponseMessage<D = unknown> =
  | { t: "res"; id: number; ok: true; data: D }
  | { t: "res"; id: number; ok: false; error: string };

export interface EventMessage<P = unknown> {
  t: "evt";
  module: string;
  event: string;
  payload: P;
}

/**
 * Events about the hub itself (not a module): module id "hub", reserved.
 * event "modules" -> ModuleInfo[]   (a module was added or removed while running; hub 0.10+)
 */
export const HUB_EVENTS_ID = "hub";

export type HubToWidget = HelloMessage | ResponseMessage | EventMessage;
export type WidgetToHub = RequestMessage;

export function isRequest(value: unknown): value is RequestMessage {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.t === "req" &&
    typeof v.id === "number" &&
    Number.isFinite(v.id) &&
    typeof v.module === "string" &&
    typeof v.action === "string"
  );
}

// ---------------------------------------------------------------------------
// Built-in module contracts. Each module documents its actions/events here so
// both sides stay in sync. Third-party modules can define their own types.
// ---------------------------------------------------------------------------

// --- ui -------------------------------------------------------------------
// Serves the widget UI bundle over HTTP at /m/ui/app.js and /m/ui/app.css.
// action "version" -> { version: number }
// action "set-lang" (UiLangPayload) -> null   (interface language, saved by the hub)
// event  "changed" -> { version: number }   (bundle rebuilt: widgets reload)
// event  "lang"    -> UiLangPayload          (language changed from the Edge or the tray)
// action "settings" -> UiSettings             (hub settings shown in the control panel; hub 0.9+)
// action "set-settings" (Partial<UiSettings>) -> UiSettings
// event  "settings" -> UiSettings             (changed from the Edge or the tray)
export const UI_ID = "ui";

export interface UiLangPayload {
  lang: Lang;
}

export interface UiSettings {
  /** While the hub's window shows the interface on the XENEON EDGE, the mouse cannot go onto it (touch only). */
  blockMouse: boolean;
  /** Raidtech Edge Hub starts with Windows (absent when the hub cannot tell). */
  autostart?: boolean;
  /** Order and visibility of the modules in the dock, shared by every screen (absent on hubs older than 0.10). */
  dock?: DockLayout;
  /** Lite mode: no blur and no looping animations, lighter on the graphics card (absent on hubs older than 0.13 = off). */
  lite?: boolean;
  /** How the Edge Islands behave, shared by every screen (absent on hubs older than 0.16: the defaults). */
  islands?: IslandSettings;
}

/** The Edge Islands, drawn by the interface from what each Edge describes (hub 0.16+). */
export interface IslandSettings {
  /** Islands shown at all (hub 0.16.6+; earlier hubs had no switch). */
  enabled: boolean;
  /** Over a button or text of the view: slide to a free spot. Always "move" since 0.16.6 ("hide" and "off" were dropped). */
  avoid: "move" | "hide" | "off";
  /** At the top of the screen. Always "top" since 0.16.6. */
  position: "top" | "bottom";
  /** Islands spring in, morph, slide and shrink away (off: they just appear; Lite mode turns this off too). */
  animations: boolean;
  /** Islands shown whole at once; the others wait as small dots. Always 3 since 0.16.6 (they go slim side by side). */
  max: number;
  /** Edges (or add-ons) whose islands are never shown. */
  muted: string[];
  /** While a game runs (an island marked `game`): only calls and alerts besides the game's own islands. */
  quietInGame: boolean;
  /**
   * The island styles worn (hub 0.16.23+; one `skin` string from 0.16.20): ids of installed styles, at most one per
   * slot, set space-separated as `data-skin` on the islands' host so their CSS applies; [] = the default look.
   */
  skins: string[];
}

export const DEFAULT_ISLAND_SETTINGS: IslandSettings = { enabled: true, avoid: "move", position: "top", animations: true, max: 3, muted: [], quietInGame: false, skins: [] };

/** What a style id may be (the Store's package ids): lowercase letters, digits and dashes. */
const SKIN_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Styles worn at once at most (one per slot, with room for slots to come). */
const MAX_SKINS = 8;

function cleanSkins(o: { skins?: unknown; skin?: unknown }): string[] {
  // Settings saved by 0.16.20–0.16.22 hold one `skin`.
  const list = Array.isArray(o.skins) ? o.skins : typeof o.skin === "string" && o.skin ? [o.skin] : [];
  return [...new Set(list.filter((x): x is string => typeof x === "string" && SKIN_RE.test(x)))].slice(0, MAX_SKINS);
}

/** Settings from anywhere (a file, a request) made valid: unknown values fall back to the defaults. */
export function cleanIslandSettings(v: unknown): IslandSettings {
  const d = DEFAULT_ISLAND_SETTINGS;
  const o = v && typeof v === "object" ? (v as Partial<Record<keyof IslandSettings | "skin", unknown>>) : {};
  return {
    enabled: typeof o.enabled === "boolean" ? o.enabled : d.enabled,
    // Fixed since 0.16.6: whatever an older version saved, islands move away, sit at the top and show as many as fit.
    avoid: d.avoid,
    position: d.position,
    animations: typeof o.animations === "boolean" ? o.animations : d.animations,
    max: d.max,
    muted: Array.isArray(o.muted) ? [...new Set(o.muted.filter((x): x is string => typeof x === "string"))].slice(0, 100) : [],
    quietInGame: typeof o.quietInGame === "boolean" ? o.quietInGame : d.quietInGame,
    skins: cleanSkins(o),
  };
}

export interface DockLayout {
  /** Module ids in the user's order; modules not listed come after, in their default order. */
  order: string[];
  /** Module ids hidden from the dock (and from the home screen). */
  hidden: string[];
  /**
   * Installed modules ("Edges") that have their own button in the dock; the others are only in the Edges app
   * (hub 0.11+). Absent: every installed module not in `hidden` is pinned (layouts saved before 0.11).
   */
  pinned?: string[];
  /**
   * The apps the user put in the dock under the fixed ones (Home, Edges, Apps), in order, at most DOCK_SLOTS
   * (hub 0.12+). Absent: taken from `order`, `hidden` and `pinned` (layouts saved before 0.12).
   */
  slots?: string[];
  /** Order of the Edges in the Edges app (hub 0.12.4+). Edges not listed come after. */
  edges?: string[];
}

/** How many apps the user can add to the dock, under the fixed ones. */
export const DOCK_SLOTS = 3;

// --- store ----------------------------------------------------------------
// Modules installed next to the hub, in <dataDir>\modules\<id>\ (manifest.json + files). Hub 0.10+.
// Their data stays in <dataDir>\modules-data\<id>\, which is never deleted with the module.
// action "list"   -> StoreState
// action "rescan" -> StoreState   (reads the modules folder again: loads new modules, reloads changed ones)
// action "open-folder" -> null     (opens the modules folder in the Explorer, on the PC)
// action "check" -> StoreState     (reads the catalogue of raidtech-edge-modules on GitHub now; also every 6 h)
// action "install" (StoreIdPayload) -> null      (downloads, checks and installs or updates; progress in "changed")
// action "uninstall" (StoreIdPayload) -> StoreState   (removes the module's code, keeps its data)
// action "erase-data" (StoreIdPayload) -> StoreState  (deletes modules-data\<id> of a module that is not installed)
// http   /m/store/catalog-icon/<id>   icon of a catalogue module (downloaded and checked by the hub)
// event  "changed" -> StoreState
// http   /m/store/pkg/<id>/<file>   the files the manifest declares (view, style, icon)
export const STORE_ID = "store";

/** Version of the module contract (window.RaidtechEdge, globalThis.RaidtechEdgeHub) given to modules. */
export const MODULE_SDK = 1;

/** A text in both languages, or the same text for both. */
export type LocalText = string | { en: string; fr?: string };

/** manifest.json of an installed module. */
export interface ModuleManifest {
  id: string;
  name: LocalText;
  version: string;
  description?: LocalText;
  author?: string;
  /** Module contract version it was built for (MODULE_SDK). */
  sdk: number;
  /** Oldest Raidtech Edge Hub it runs on. */
  minHub?: string;
  /** PC side: a CommonJS or ES module file whose default export is a HubModule (or a function returning one). */
  hub?: string;
  /** Edge side: a script that calls window.RaidtechEdge.register(). */
  view?: string;
  /** Edge side: a stylesheet loaded with the view. */
  style?: string;
  /** SVG or PNG icon, for the dock when the view gives none. */
  icon?: string;
  /** Id of the Edge this add-on plugs into: no dock button, a tab in that Edge. */
  addonOf?: string;
  /** Oldest version of that Edge it needs. */
  addonOfMin?: string;
  /**
   * "cosmetic" (hub 0.16.21+): a style, only a stylesheet (`style`), no hub, no view, no add-on; it styles under
   * `[data-skin~="<id>"]` and the user wears it from the Store's Styles tab. Absent: an Edge (or an add-on).
   */
  kind?: ModuleKind;
  /** What a style dresses: "island" (the Edge Islands). */
  target?: CosmeticTarget;
  /** Where a style sits (hub 0.16.23+): one style per slot is worn at once. Absent: "material". */
  slot?: StyleSlot;
  /**
   * Styles it cannot be worn with, whatever their slot (hub 0.16.23+): wearing it takes them off. An id, or
   * "slot:<shape|material|effect>" for every style of that slot (hub 0.16.24+).
   */
  conflicts?: string[];
  /** What changed in each version (hub 0.15+), newest first: the Store shows it with updates. */
  changelog?: ChangelogEntry[];
}

export type ModuleKind = "cosmetic";
export type CosmeticTarget = "island";
/**
 * The slots of a style, in the order their stylesheets load (a later one wins a tie):
 * - "shape": where the bar sits and its outline (Notch);
 * - "material": its fill, colours and light, given to the others as `--isl-surface` (Liquid glass, Edge tint);
 * - "effect": what plays on top (Sound aura).
 */
export type StyleSlot = "shape" | "material" | "effect";
export const STYLE_SLOTS: readonly StyleSlot[] = ["shape", "material", "effect"];

/** What wearing needs to know of a style. */
export interface StyleInfo {
  id: string;
  target?: CosmeticTarget;
  slot?: StyleSlot;
  conflicts?: string[];
}

/**
 * The styles worn once `id` is put on: it replaces the one in its slot for the same target, and any it conflicts with
 * or that conflicts with it. Styles not in `known` (uninstalled) are dropped.
 */
export function wearStyle(worn: readonly string[], id: string, known: readonly StyleInfo[]): string[] {
  const by = new Map(known.map((s) => [s.id, s]));
  const it = by.get(id);
  if (!it) return worn.filter((w) => by.has(w));
  const slot = (s: StyleInfo) => s.slot ?? "material";
  // A conflict names a style, or "slot:<slot>" for every style of that slot.
  const against = (a: StyleInfo, b: StyleInfo) => !!a.conflicts?.some((c) => c === b.id || c === `slot:${slot(b)}`);
  const clash = (s: StyleInfo) =>
    ((s.target ?? "island") === (it.target ?? "island") && slot(s) === slot(it)) || against(it, s) || against(s, it);
  const kept = worn.filter((w) => w !== id && by.has(w) && !clash(by.get(w)!));
  return [...kept, id];
}

/** The styles that wearing `id` would take off (for "Replaces …" on its button). */
export function stylesReplaced(worn: readonly string[], id: string, known: readonly StyleInfo[]): string[] {
  const after = new Set(wearStyle(worn, id, known));
  return worn.filter((w) => w !== id && !after.has(w));
}

/** What changed in one version of a module: one line per change. */
export interface ChangelogEntry {
  version: string;
  notes: LocalText[];
}

/** An installed module, as the store reports it. */
export interface PackageInfo {
  id: string;
  name: LocalText;
  version: string;
  /** Changes whenever its files change (even without a new version): the Edge reloads it. */
  rev?: string;
  description?: LocalText;
  author?: string;
  /** "store": installed from the catalogue; "local": a folder dropped in modules\ by hand or by a build. */
  source: "local" | "store";
  /** URLs (paths on the hub) of the files the Edge loads. */
  view?: string;
  style?: string;
  icon?: string;
  /** It replaces a built-in module with the same id. */
  overrides?: boolean;
  /** Id of the Edge this add-on plugs into: no dock button, a tab in that Edge. */
  addonOf?: string;
  /** "cosmetic": a style (only its stylesheet is loaded); absent: an Edge or an add-on. */
  kind?: ModuleKind;
  /** What a style dresses. */
  target?: CosmeticTarget;
  /** A style's slot (absent: "material") and the styles it cannot be worn with. */
  slot?: StyleSlot;
  conflicts?: string[];
  /** Why it is not running (bad manifest, too new, failed to start…). */
  error?: string;
}

/** A module of the catalogue, as the Store shows it. */
export interface CatalogItem {
  id: string;
  name: LocalText;
  version: string;
  description?: LocalText;
  author?: string;
  /** Reviewed before it was published. */
  verified: boolean;
  /** Path on the hub of its icon. */
  icon?: string;
  /** Id of the Edge this add-on plugs into: no dock button, a tab in that Edge. */
  addonOf?: string;
  /** "cosmetic": a style (the Store's Styles tab); absent: an Edge or an add-on. */
  kind?: ModuleKind;
  /** What a style dresses. */
  target?: CosmeticTarget;
  /** A style's slot (absent: "material") and the styles it cannot be worn with. */
  slot?: StyleSlot;
  conflicts?: string[];
  /** Bytes to download. */
  size: number;
  /** Version installed on this PC, if any. */
  installed?: string;
  /** The catalogue has a newer version than the installed one. */
  update: boolean;
  /** Runs on this hub; otherwise `reason` says why (hub too old…). */
  compatible: boolean;
  reason?: string;
  /** What changed in its latest versions, newest first (at most 10). */
  changelog?: ChangelogEntry[];
}

export interface StoreJob {
  id: string;
  phase: "downloading" | "installing" | "removing" | "error";
  /** 0..1 while downloading. */
  progress?: number;
  /** What went wrong, when phase is "error" (until the next action on this module). */
  message?: string;
}

export interface StoreState {
  packages: PackageInfo[];
  /** The catalogue, once read (hub 0.10+). */
  catalog?: {
    modules: CatalogItem[];
    /** Epoch ms of the last successful read. */
    checkedAt?: number;
    checking?: boolean;
    /** Why the last read failed. */
    error?: string;
  };
  /** Installs and removals in progress. */
  jobs?: StoreJob[];
  /** Modules not installed whose settings are kept (modules-data\<id>): "Erase data" can delete them. */
  data?: string[];
}

export interface StoreIdPayload {
  id: string;
}

// --- update ---------------------------------------------------------------
// Updates Raidtech Edge Hub itself from the GitHub releases of the project.
// action "state"   -> HubUpdateState
// action "check"   -> HubUpdateState   (asks GitHub for the latest release)
// action "install" -> null             (downloads and runs the new exe; progress comes as "state" events,
//                                       then the hub restarts and widgets reload on the new hubVersion)
// event  "state"   -> HubUpdateState
export const UPDATE_ID = "update";

export type HubUpdatePhase = "idle" | "checking" | "downloading" | "installing" | "error";

export interface HubUpdateState {
  /** Running version. */
  current: string;
  /** Latest published version, once checked. */
  latest?: string;
  /** A newer version is published. */
  available: boolean;
  /** This copy can update itself (installed executable; not dev / portable). */
  canInstall: boolean;
  /** Why it cannot, when canInstall is false. */
  reason?: string;
  phase: HubUpdatePhase;
  /** Download progress 0..1 while downloading. */
  progress?: number;
  /** Error detail when phase is "error". */
  message?: string;
  /** Epoch ms of the last successful check. */
  checkedAt?: number;
  /** What's new in each published version newer than `current`, newest first (while `available`). */
  notes?: HubReleaseNotes[];
  /** What's in the running version, once checked (shown while there is nothing newer). */
  currentNotes?: HubReleaseNotes;
}

/**
 * Release notes of one version, as Markdown. The release body on GitHub is in English; the French
 * text rides in an HTML comment `<!-- fr … -->` at its end (hidden on GitHub). `fr` is missing when
 * the release has none: show `en`.
 */
export interface HubReleaseNotes {
  version: string;
  en: string;
  fr?: string;
}

// --- launcher -------------------------------------------------------------
// action "list"     -> LauncherItem[]   (in the user's order)
// action "launch"   (LauncherLaunchPayload) -> null   (starts the app, then brings its window to the front)
// action "catalog"  -> LauncherCatalogApp[]   (apps of the PC's Start menu, that can be added; slow the first time)
// action "add"      (LauncherAddPayload) -> LauncherItem[]
// action "remove"   (LauncherLaunchPayload) -> LauncherItem[]
// action "favorite" (LauncherFavoritePayload) -> LauncherItem[]
// action "arrange"  (LauncherArrangePayload) -> LauncherItem[]   (new order and favorites, after a drag)
// event  "changed"  -> LauncherItem[]   (config changed, from the Edge or edited on disk)
export const LAUNCHER_ID = "launcher";

export interface LauncherItem {
  id: string;
  label: string;
  /** Icon URL path on the hub HTTP server (e.g. "/m/launcher/icons/<key>.png"), if any. */
  icon?: string;
  /** Optional accent color for the tile (CSS color). */
  color?: string;
  /** Shown in the favorites, before the other apps. */
  favorite?: boolean;
}

export interface LauncherLaunchPayload {
  id: string;
}

/** An app installed on the PC (Start menu), offered in the "add" picker. */
export interface LauncherCatalogApp {
  /** Windows AppUserModelID (or path) of the app, as given by the Start menu. */
  appId: string;
  name: string;
  icon?: string;
  /** Id of the launcher item that opens this app, when it is already added. */
  itemId?: string;
}

export interface LauncherAddPayload {
  /** An appId from "catalog": the widget never sends paths or commands. */
  appId: string;
  favorite?: boolean;
}

export interface LauncherFavoritePayload {
  id: string;
  /** Omit to toggle. */
  value?: boolean;
}

export interface LauncherArrangePayload {
  /** Every item, in the new order (items missing from the list keep their place at the end). */
  items: { id: string; favorite: boolean }[];
}

// --- system ---------------------------------------------------------------
// action "stats" -> SystemStats
// event  "stats" -> SystemStats   (pushed every couple of seconds)
export const SYSTEM_ID = "system";

export interface SystemStats {
  cpu: number; // 0..100
  memUsed: number; // bytes
  memTotal: number; // bytes
  uptime: number; // seconds
  hostname: string;
}

// --- media ----------------------------------------------------------------
// What is playing on the PC (any app that shows in Windows' media overlay: Spotify, YouTube Music,
// a browser tab, VLC…) and the volume mixer. The widget only ever sends session ids / app keys the hub listed.
// action "state"    -> MediaState
// action "control"  (MediaControlPayload) -> MediaState   (play/pause, next, seek…)
// action "select"   (MediaSelectPayload) -> MediaState    (which session the Edge controls; null: follow Windows)
// action "audio"    -> MediaAudioState                    (master volume and per-app volumes)
// action "volume"   (MediaVolumePayload) -> MediaAudioState
// action "lyrics"   (MediaLyricsPayload) -> MediaLyrics    (looked up on lrclib.net, only when asked)
// action "app-volume" (MediaAppVolumePayload) -> MediaState (the player's own volume: YouTube Music, Spotify)
// action "connect"  (MediaConnectPayload) -> null          (links the hub to the player: YouTube Music asks to
//                                                           allow it, Spotify opens its sign-in page on the PC)
// action "queue"    (MediaQueuePayload) -> MediaQueue      (linked players only; asked when the panel opens)
// action "queue-play"   (MediaQueuePayload with index and id) -> MediaQueue (YouTube Music: jump to that track)
// action "queue-remove" (MediaQueuePayload with index and id) -> MediaQueue (YouTube Music)
// action "playlists"    (MediaQueuePayload) -> MediaPlaylists  (Spotify: the user's playlists)
// action "playlist-play" (MediaPlaylistPlayPayload) -> null   (Spotify Premium)
// action "settings"     (Partial<MediaSettings>: what to change, or nothing) -> MediaSettingsState
// event  "state"    -> MediaState        (pushed on every change while a widget is connected)
// event  "audio"    -> MediaAudioState
// Artwork and app icons are served by the hub under /m/media/. High-definition artwork comes from the
// player when it gives one (YouTube Music, Spotify), else from Deezer's public search.
export const MEDIA_ID = "media";

/** Players the hub can talk to directly (their own volume, high-definition artwork). */
export type MediaLinkApp = "ytm" | "spotify";

export interface MediaLink {
  app: MediaLinkApp;
  /**
   * ready: linked; off: YouTube Music's "API Server" plugin is disabled; unconfigured: spotify.json has
   * no clientId; unauthorized: "connect" needed; error: see message (e.g. Spotify Premium required).
   */
  status: "ready" | "off" | "unconfigured" | "unauthorized" | "connecting" | "error";
  message?: string;
  /**
   * YouTube Music's volume plugins that break the volume set from the Edge, to turn off in YouTube
   * Music: "precise-volume" (with YouTube Music's own curve), "exponential-volume".
   */
  plugins?: YtmVolumePlugin[];
}

export type YtmVolumePlugin = "precise-volume" | "exponential-volume";

export interface MediaAppVolumePayload {
  session?: string;
  /** 0..100 */
  volume?: number;
  mute?: boolean;
}

export interface MediaConnectPayload {
  session?: string;
}

export interface MediaQueueItem {
  /** The player's id of the track (checked by "queue-play" / "queue-remove": the queue may have changed). */
  id: string;
  title: string;
  artist: string;
  /** ms; 0 if unknown. */
  duration: number;
  /** Hub path of a small cover. */
  art?: string;
  /** The track playing now. */
  current?: boolean;
}

export interface MediaQueue {
  session: string;
  items: MediaQueueItem[];
  /** Tap a track to play it (YouTube Music). */
  canPlay: boolean;
  /** Remove a track (YouTube Music). */
  canRemove: boolean;
}

export interface MediaQueuePayload {
  session?: string;
  index?: number;
  id?: string;
}

export interface MediaPlaylist {
  id: string;
  name: string;
  owner?: string;
  tracks: number;
  art?: string;
}

export interface MediaPlaylists {
  session: string;
  items: MediaPlaylist[];
}

export interface MediaPlaylistPlayPayload {
  session?: string;
  id: string;
}

/**
 * How the hub reads YouTube Music's volume. null: follow what YouTube Music has; true / false: the
 * user's choice.
 */
export interface MediaSettings {
  /** "Precise volume" plugin: its saved value is the bar's own number. */
  ytmPreciseVolume: boolean | null;
  /**
   * YouTube Music's exponential volume (a YouTube Music feature, not the "Exponential volume"
   * plugin): its bar sets the player through a curve (bar 65 -> 34), the API reports the player.
   */
  ytmExponentialVolume: boolean | null;
}

export interface MediaSettingsState {
  settings: MediaSettings;
  /** What the hub uses now. */
  effective: { ytmPreciseVolume: boolean; ytmExponentialVolume: boolean };
  /**
   * What YouTube Music has: the plugin from its config (undefined: unreadable), the curve as measured
   * when the Edge last set the volume (undefined: not measured yet).
   */
  detected: { ytmPreciseVolume?: boolean; ytmExponentialVolume?: boolean };
}

export type MediaStatus = "playing" | "paused" | "stopped" | "changing" | "opened" | "closed";
export type MediaRepeat = "none" | "track" | "list";

export interface MediaSession {
  /** Windows' id of the app (AppUserModelID), e.g. "Spotify.exe". */
  id: string;
  /** App name, e.g. "Spotify". */
  app: string;
  /** Hub URL of the app's icon. */
  icon?: string;
  title: string;
  artist: string;
  album: string;
  /** Hub URL of the artwork. */
  art?: string;
  /** Accent color taken from the artwork (CSS color). */
  color?: string;
  status: MediaStatus;
  /** Track length in ms (0: unknown, e.g. some browser videos). */
  duration: number;
  /** Position in ms at `positionAt` (epoch ms): add the time since then while playing. */
  position: number;
  positionAt: number;
  /** Unknown when the app does not say. */
  shuffle?: boolean;
  repeat?: MediaRepeat;
  /** What the app accepts right now. */
  can: { play: boolean; pause: boolean; next: boolean; previous: boolean; seek: boolean; shuffle: boolean; repeat: boolean };
  /** Key of the same app in the volume mixer (MediaAudioApp.key), when found. */
  audio?: string;
  /** The player's own link with the hub, for players that have one. */
  link?: MediaLink;
  /** The player's own volume (its volume bar, not Windows' mixer), when linked. */
  appVolume?: { volume: number; mute: boolean };
}

export interface MediaState {
  /** Every app with a media session, the controlled one included. */
  sessions: MediaSession[];
  /** Id of the session the Edge controls, or null when nothing plays. */
  current: string | null;
  /** The user picked `current` on the Edge (otherwise it follows Windows). */
  pinned: boolean;
}

export type MediaControlAction = "toggle" | "play" | "pause" | "next" | "previous" | "seek" | "shuffle" | "repeat";

export interface MediaControlPayload {
  /** Defaults to the current session. */
  session?: string;
  action: MediaControlAction;
  /** seek: position in ms; shuffle: boolean; repeat: MediaRepeat. */
  value?: number | boolean | MediaRepeat;
}

export interface MediaSelectPayload {
  session: string | null;
}

export interface MediaAudioApp {
  /** Process name ("spotify"), or "system" for Windows' sounds. */
  key: string;
  name: string;
  icon?: string;
  /** 0..100 */
  volume: number;
  mute: boolean;
  /** Making sound right now (or recently). */
  active: boolean;
}

export interface MediaAudioState {
  /** Name of the default output (e.g. "Speakers"). */
  device?: string;
  /** Master volume 0..100. */
  volume: number;
  mute: boolean;
  apps: MediaAudioApp[];
}

export interface MediaVolumePayload {
  /** "master" or a MediaAudioApp key. */
  target: string;
  /** 0..100 */
  volume?: number;
  mute?: boolean;
}

export interface MediaLyricsPayload {
  /** Defaults to the current session. */
  session?: string;
}

export interface MediaLyrics {
  /** "artist|title": the track these lyrics belong to. */
  key: string;
  found: boolean;
  instrumental?: boolean;
  /** Time-synced lines (ms), when available. */
  synced?: { time: number; text: string }[];
  plain?: string;
}

// --- discord --------------------------------------------------------------
// Talks to the local Discord client over its RPC named pipe, with the user's own
// Discord developer application (see docs/DISCORD.md).
// action "state"       -> DiscordState
// action "authorize"   -> null        (starts the OAuth prompt inside Discord; progress comes as "state" events)
// action "mute"        (DiscordTogglePayload) -> null
// action "deafen"      (DiscordTogglePayload) -> null
// action "audio"       (DiscordAudioPayload) -> null      (mic/output volume, voice activity vs push-to-talk)
// action "user"        (DiscordUserPayload) -> null       (local volume / local mute of a participant)
// action "leave"       -> null
// action "join"        (DiscordJoinPayload) -> null
// action "guilds"      -> DiscordGuild[]                  (recently used servers first)
// action "channels"    (DiscordChannelsPayload) -> DiscordGuildChannels
// action "places"      -> DiscordPlaces                   (favorite and recent voice channels, with who is inside)
// action "favorite"    (DiscordFavoritePayload) -> null
// action "chat"        (DiscordChatPayload) -> null       (read a text channel instead of the voice channel's chat)
// action "messages"    -> DiscordMessage[]                (current chat, oldest first)
// action "open-link"   (DiscordOpenLinkPayload) -> null   (opens a link of a message in the PC's browser)
// action "video"       -> null        (toggle camera)
// action "screenshare" -> null        (toggle screen share; starting opens Discord's source picker on the PC)
// action "sounds"      -> DiscordSound[]   (soundboard)
// action "play-sound"  (DiscordPlaySoundPayload) -> null
// action "notifications" -> DiscordNotification[]   (newest first)
// action "notifications-read" -> null
// action "seen"        (DiscordChannelRef) -> null        (that conversation was read on the Edge: its notifications go away)
// action "clear-notifications" (DiscordClearPayload) -> null (empties the bell, or one conversation: DM counts too)
// action "friends"     -> DiscordFriend[]                 (favorite people, and the voice channel they are in)
// action "friend"      (DiscordFriendPayload) -> null     (adds or removes a favorite person)
// action "people"      (DiscordPeoplePayload) -> DiscordFriend[] (people to pick from: known ones, or a search)
// action "channel-alert" (DiscordFavoritePayload) -> null (a favorite channel: tell when someone opens it, on by default)
// action "answer"      (DiscordAnswerPayload) -> null     (joins the call of a DM / group DM)
// action "ignore-call" -> null        (declines the incoming call: Esc in the Discord app, which rings until then)
// action "open-in-discord" (DiscordChannelRef) -> null   (shows that channel in the Discord app)
// action "send"        (DiscordSendPayload) -> null       (types the message into the Discord app: see docs/DISCORD.md)
// action "pin-guild"   (DiscordPinGuildPayload) -> null   (servers kept at the top of the servers menu)
// action "move-favorite" (DiscordMoveFavoritePayload) -> null (reorders the favorite voice channels)
// action "dm-info"     (DiscordChannelRef) -> DiscordDmInfo   (members of a DM / group, who is in its call)
// action "dms"         -> DiscordDm[]                     (known direct conversations, most recent first)
// action "forget-dm"   (DiscordChannelRef) -> null        (removes a conversation from that list)
// action "volume-profiles" -> DiscordVolumeProfile[]
// action "save-volume-profile" (DiscordSaveProfilePayload) -> DiscordVolumeProfile (new one, or over an existing one)
// action "apply-volume-profile" (DiscordProfileRef) -> null (the people in the call, then those who join it)
// action "delete-volume-profile" (DiscordProfileRef) -> null
// event  "volume-profiles-changed" -> null   (request "volume-profiles" again)
// event  "dms-changed" -> null       (request "dms" again)
// event  "notification" -> DiscordNotification
// event  "voice-alert" -> DiscordNotification (kind "voice": a favorite person came to voice, or a favorite channel opened)
// event  "friends"     -> DiscordFriend[]    (they changed, or one of them came, moved or left)
// event  "notifications" -> DiscordNotification[]   (the whole list, after some were cleared)
// event  "state"       -> DiscordState
// event  "places-changed" -> null    (favorites/recents changed: request "places" again)
// event  "messages"    -> DiscordMessage[]   (whole chat, when the chat channel changes)
// event  "message"     -> DiscordMessage     (new or edited message)
// event  "message-deleted" -> { id: string }
// Images are proxied by the hub under /m/discord/ (avatars, server icons, emojis, attachments, embeds):
// the widget only ever loads URLs the hub gave it.
export const DISCORD_ID = "discord";

export type DiscordStatus =
  /** discord.json has no clientId/clientSecret yet. */
  | "unconfigured"
  /** The Discord desktop app is not running (no RPC pipe). */
  | "offline"
  | "connecting"
  /** Connected to Discord but no valid token: the user must tap "Autoriser". */
  | "unauthorized"
  /** OAuth prompt shown inside Discord, waiting for the user. */
  | "authorizing"
  | "ready"
  | "error";

export interface DiscordVoiceUser {
  id: string;
  name: string;
  /** Hub URL path of the avatar, if the user has one. */
  avatar?: string;
  speaking: boolean;
  /** Muted (self or by the server). */
  mute: boolean;
  /** Deafened (self or by the server). */
  deaf: boolean;
  /** Our local volume for this user, 0..200 (100 = normal), on the same scale as the Discord client's slider. */
  volume: number;
  /** Muted locally by us ("Couper pour moi"). */
  localMute: boolean;
  /** True for the signed-in user. */
  self: boolean;
  /** Sharing their screen (Go Live), when Discord reports it. */
  streaming: boolean;
  /** Camera on, when Discord reports it. */
  video: boolean;
}

export interface DiscordChannel {
  id: string;
  name: string;
  guildId?: string;
  guild?: string;
  guildIcon?: string;
  /** When we joined (epoch ms), for the call timer. */
  since: number;
  users: DiscordVoiceUser[];
}

/** The channel whose messages are shown: the voice channel's own chat, or a text channel the user picked. */
export interface DiscordChatChannel {
  id: string;
  name: string;
  guild?: string;
  kind: "voice" | "text" | "dm";
  /** Its messages are on their way from Discord. */
  loading?: boolean;
}

export interface DiscordState {
  status: DiscordStatus;
  /** Human-readable detail for "error" (and sometimes "unauthorized"). */
  message?: string;
  /** The signed-in Discord user, once ready. */
  user?: { id: string; name: string; avatar?: string };
  /** Own microphone / audio state, once ready. */
  mute: boolean;
  deaf: boolean;
  /** Microphone volume 0..100 and output volume 0..200, once ready. */
  inputVolume: number;
  outputVolume: number;
  /** Voice activity or push-to-talk. */
  mode: DiscordVoiceMode;
  /** Current voice channel, or null when not in one. */
  channel: DiscordChannel | null;
  /** Channel shown in the chat panel, or null. */
  chat: DiscordChatChannel | null;
  /** Ids of favorite voice channels. */
  favorites: string[];
  /** Favorite channels that do not tell when someone opens them. */
  quietChannels?: string[];
  /** Ids of the pinned servers, in order: listed first in the servers menu. */
  pinnedGuilds: string[];
  /** Servers recently visited (voice or text channel), most recent first: the server column. */
  recentGuilds: string[];
  /** Camera and screen share on. */
  video: boolean;
  screenshare: boolean;
  /** Audio devices and processing. */
  inputDevices: DiscordDevice[];
  outputDevices: DiscordDevice[];
  inputDevice?: string;
  outputDevice?: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGain: boolean;
  /** Unread notifications (DMs, mentions, calls). */
  unread: number;
  /** Incoming call, until answered, ignored or gone. */
  ringing: DiscordNotification | null;
  /** Granted permissions are missing for some features: authorize again. */
  missingScopes: boolean;
  /** Volume profile put on during this call. */
  volumeProfile?: string;
}

/** One person's volume in a profile (same scale as DiscordVoiceUser.volume). */
export interface DiscordProfilePerson {
  id: string;
  name: string;
  avatar?: string;
  volume: number;
  localMute: boolean;
}

export interface DiscordVolumeProfile {
  id: string;
  name: string;
  people: DiscordProfilePerson[];
}

export interface DiscordProfileRef {
  id: string;
}

export interface DiscordSaveProfilePayload {
  /** An existing profile; omit for a new one. */
  id?: string;
  /** Needed for a new one; renames an existing one. */
  name?: string;
  /** Existing one: also take the volumes of the call (always done for a new one). */
  capture?: boolean;
}

export interface DiscordDevice {
  id: string;
  name: string;
}

export type DiscordVoiceMode = "voice" | "ptt";

export interface DiscordTogglePayload {
  /** Omit to toggle. */
  value?: boolean;
}

export interface DiscordAudioPayload {
  inputVolume?: number;
  outputVolume?: number;
  mode?: DiscordVoiceMode;
  inputDevice?: string;
  outputDevice?: string;
  noiseSuppression?: boolean;
  echoCancellation?: boolean;
  autoGain?: boolean;
}

export interface DiscordSound {
  id: string;
  name: string;
  guildId: string;
  /** Server name, or "Default" ("Par défaut" in French) for Discord's default sounds. */
  guild?: string;
  /** Unicode emoji, if any. */
  emoji?: string;
  /** Hub URL of a custom emoji image, if any. */
  emojiSrc?: string;
}

export interface DiscordPlaySoundPayload {
  guildId: string;
  soundId: string;
}

export interface DiscordNotification {
  id: string;
  kind: "dm" | "mention" | "call" | "voice" | "other";
  channelId: string;
  title: string;
  body: string;
  /** Hub URL of the sender's avatar or the server icon. */
  icon?: string;
  /** Epoch ms. */
  timestamp: number;
  /** Direct message / group DM (no server). */
  direct: boolean;
  /** kind "voice": the channel to join; `friend`: a favorite person (else a favorite channel someone opened). */
  voice?: DiscordFriendVoice & { userId: string; friend: boolean };
}

/** The voice channel a favorite person is in. */
export interface DiscordFriendVoice {
  channelId: string;
  channel: string;
  guildId: string;
  guild?: string;
  guildIcon?: string;
}

export interface DiscordFriend {
  id: string;
  name: string;
  avatar?: string;
  /** In voice right now, on a server we share. */
  voice?: DiscordFriendVoice;
}

export interface DiscordFriendPayload {
  userId: string;
  /** Omit to toggle. */
  value?: boolean;
}

export interface DiscordPeoplePayload {
  /** Part of a name: searches everyone in voice on every server, and the people already known. */
  query?: string;
}

export interface DiscordClearPayload {
  /** Only this conversation or channel. */
  channelId?: string;
  /** Only the direct messages (mentions stay). */
  direct?: boolean;
}

export interface DiscordAnswerPayload {
  channelId: string;
}

export interface DiscordChannelRef {
  channelId: string;
}

export interface DiscordSendPayload {
  channelId: string;
  text: string;
}

export interface DiscordUserPayload {
  userId: string;
  volume?: number;
  localMute?: boolean;
}

export interface DiscordJoinPayload {
  channelId: string;
}

export interface DiscordChannelsPayload {
  guildId: string;
}

export interface DiscordFavoritePayload {
  channelId: string;
  /** Omit to toggle. */
  value?: boolean;
}

export interface DiscordChatPayload {
  /** A text channel or DM id, or null to follow the voice channel's chat again. */
  channelId: string | null;
  /** Display name for DMs (Discord gives none). */
  name?: string;
}

export interface DiscordPinGuildPayload {
  guildId: string;
  /** Omit to toggle. */
  value?: boolean;
}

export interface DiscordMoveFavoritePayload {
  channelId: string;
  /** Places to move by: -1 = one earlier, 1 = one later. */
  offset: number;
}

export interface DiscordDmMember {
  id: string;
  name: string;
  avatar?: string;
  /** In the conversation's call right now. */
  inCall: boolean;
  self?: boolean;
}

export interface DiscordDmInfo {
  id: string;
  name: string;
  group: boolean;
  /** Everyone in the conversation that Discord told us about (the people in the call first). */
  members: DiscordDmMember[];
  /** Number of people in the conversation's call (0: no call). */
  inCall: number;
}

/**
 * A DM or group DM the hub has seen (notification, call, opened from the Edge).
 * Discord's RPC cannot list conversations, so this list fills up as they happen.
 */
export interface DiscordDm {
  id: string;
  name: string;
  /** Hub URL path of the avatar, if known. */
  icon?: string;
  /** Epoch ms of the last activity seen. */
  lastAt: number;
  /** Last message seen. */
  preview?: string;
  /** Messages received since the conversation was last opened on the Edge. */
  unread: number;
  /** Group DM (several people). */
  group?: boolean;
}

export interface DiscordOpenLinkPayload {
  messageId: string;
  url: string;
}

export interface DiscordGuild {
  id: string;
  name: string;
  /** Hub URL path of the server icon, if any. */
  icon?: string;
}

export interface DiscordMiniUser {
  id: string;
  name: string;
  avatar?: string;
  /** Sharing their screen (Go Live), when Discord reports it. */
  streaming?: boolean;
}

/** A voice channel with who is inside (from "places" and "channels"). */
export interface DiscordVoiceChannelInfo {
  id: string;
  name: string;
  guildId: string;
  guild?: string;
  guildIcon?: string;
  /** 0 = unlimited. */
  userLimit: number;
  /** Number of people inside. */
  count: number;
  /** The first few people inside. */
  users: DiscordMiniUser[];
}

export interface DiscordTextChannelInfo {
  id: string;
  name: string;
}

export interface DiscordGuildChannels {
  voice: DiscordVoiceChannelInfo[];
  text: DiscordTextChannelInfo[];
}

export interface DiscordPlaces {
  favorites: DiscordVoiceChannelInfo[];
  recents: DiscordVoiceChannelInfo[];
}

/** Message text split into displayable pieces. */
export type DiscordTextPart =
  | { t: "text"; v: string }
  | { t: "link"; v: string }
  | { t: "mention"; v: string }
  | { t: "emoji"; name: string; src: string };

export interface DiscordAttachment {
  name: string;
  /** Hub URL of a (possibly downscaled) preview, for images and videos. */
  src?: string;
  width?: number;
  height?: number;
  /** Bytes. */
  size: number;
  kind: "image" | "video" | "file";
  /** Original URL, to open on the PC with "open-link". */
  url?: string;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  url?: string;
  site?: string;
  /** CSS color of the side bar. */
  color?: string;
  image?: string;
  thumbnail?: string;
}

export interface DiscordReaction {
  /** Unicode emoji, or the custom emoji's name. */
  emoji: string;
  /** Hub URL of a custom emoji image. */
  src?: string;
  count: number;
  /** We reacted. */
  me: boolean;
}

export interface DiscordMessage {
  id: string;
  authorId: string;
  author: string;
  avatar?: string;
  /** Role color of the author (CSS color), if any. */
  color?: string;
  /** Plain readable text (mentions and emojis resolved), e.g. for reply excerpts. */
  content: string;
  parts: DiscordTextPart[];
  attachments: DiscordAttachment[];
  embeds: DiscordEmbed[];
  reactions: DiscordReaction[];
  /** The message this one replies to, when it is still in the loaded history. */
  reply?: { author: string; text: string };
  /** Epoch ms. */
  timestamp: number;
  edited: boolean;
  bot: boolean;
  /** System message (call, join, pin, boost…): shown as one centered line instead of a message. */
  system?: { kind: "call" | "join" | "pin" | "boost" | "other"; text: string };
}