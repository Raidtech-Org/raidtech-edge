import type { ComponentChildren, ComponentType, JSX } from "preact";

/**
 * The widget-side half of a module. Built-in ones are listed in ./registry.ts; installed ones call
 * window.RaidtechEdge.register() from their view.js (see ../sdk.ts).
 * If `hubModule` is set, the shell shows a friendly "start the hub" screen
 * instead of the view while that hub module is unavailable.
 */
export interface WidgetModule {
  id: string;
  name: string;
  /** Dock button and home card. */
  icon: () => JSX.Element;
  /**
   * Full-color icon of an installed Edge (its manifest's icon), for the Edges app and the Store, when the view gives
   * its own `icon` for the dock and home (e.g. EdgeCord: one color there, its logo in the Edges app).
   */
  art?: () => JSX.Element;
  hubModule?: string;
  View: ComponentType;
  /** Hook: shows a red dot (true) or a red badge with an icon on the module's dock button and home card (e.g. Discord mic cut). */
  useAlert?: () => ModuleAlert;
  /** Hook: one short line of live state on the module's tile in the Edges app (e.g. "#general · 4 in voice"). */
  useGlance?: () => ModuleGlance;
  /**
   * Small live pill at the top of the screen while another module is shown (e.g. the Discord call):
   * renders null when there is nothing live. `onOpen` shows this module.
   */
  Island?: ComponentType<{ onOpen(): void }>;
  /**
   * Hook: what the module's Edge Island shows while another view is on screen, or null (Raidtech Edge Hub 0.16+).
   * The interface draws it, places it, animates it and arbitrates between Edges. Preferred over `Island`.
   */
  useIsland?: () => IslandSpec | null | undefined;
  /** Brand color (CSS color): tints its tile in the Edges app (default: the accent). */
  color?: string;
  /** Where it comes from: part of the interface, or installed in the hub's modules folder. */
  source?: "builtin" | "installed";
  /** Fixed at the top of the dock (Home, Edges, Apps): cannot be moved or removed. */
  required?: boolean;
  /** A built-in module shown in the Edges app with the installed ones (Media, System); it cannot be uninstalled. */
  edge?: boolean;
}

/** false: nothing; true: a red dot; an icon: a red badge with that icon (key: replays its pop-in when it changes). */
export type ModuleAlert = boolean | { icon: () => JSX.Element; key: string; label?: string };

/**
 * Nothing to say (null), a line of text, or a line marked live: something is going on right now (a call, a
 * recording, a timer running): its line turns red in the Edges app.
 * With `people`, the icon shows a pill instead of the text: `image` (e.g. the server's icon), `label` (e.g. the
 * voice channel's name) and a few of their avatars, "+N" for the others (like the Edge Island).
 */
export type ModuleGlance =
  | string
  | { text: string; live?: boolean; image?: string; label?: string; people?: GlancePerson[] }
  | null
  | undefined;

/** Someone shown on an Edge's icon: avatar URL (absolute), else their initial; a green ring while speaking. */
export interface GlancePerson {
  name: string;
  avatar?: string;
  speaking?: boolean;
}

/** What an installed module's view.js gives to window.RaidtechEdge.register(). Name and icon come from its manifest. */
export interface ModuleRegistration {
  id: string;
  View: ComponentType;
  /** Hub module it needs (default: its own id when the hub runs one, else none). */
  hubModule?: string;
  icon?: () => JSX.Element;
  useAlert?: () => ModuleAlert;
  /** Line of live state on its tile in the Edges app (SDK 1, Raidtech Edge Hub 0.11+; ignored before). */
  useGlance?: () => ModuleGlance;
  /** Its own pill, drawn by the Edge (any hub; on 0.16+ only used when `useIsland` is not given). */
  Island?: ComponentType<{ onOpen(): void }>;
  /** What its Edge Island shows; the interface draws it (Raidtech Edge Hub 0.16+; ignored before). */
  useIsland?: () => IslandSpec | null | undefined;
  /** Brand color (CSS color) of its tile in the Edges app (Raidtech Edge Hub 0.12.4+; ignored before). */
  color?: string;
}

/**
 * An Edge Island, described by its Edge and drawn by the interface (Raidtech Edge Hub 0.16+): a pill at the top (or
 * bottom) of the screen while another view is shown. The interface places it where it covers no button or text,
 * springs it in, morphs it when `key` changes, arbitrates between Edges by `priority`, and applies the user's island
 * settings. Pictures are absolute URLs (HUB_HTTP + path for the hub's files).
 */
export interface IslandSpec {
  /** Which view this is ("call", "msg-42", "join-7"…): a new key morphs the pill and plays its entry again. */
  key: string;
  /** "call" (incoming call), "alert" (needs you now), "live" (something going on), "info" (a pop-up, a reminder). */
  priority: IslandPriority;
  /** "wide": bigger for a moment (a message, someone joining). */
  size?: "compact" | "wide";
  /** Left of the text: faces (who is there, a green ring on who speaks), a picture, an icon or a few bars. */
  leading?: IslandLeading;
  title?: string;
  /** Second line, smaller. */
  subtitle?: string;
  /** A count after the title (e.g. 3 messages waiting). */
  badge?: number;
  /** A running clock (since this time, ms) after the text: a call, a game session. */
  timer?: number;
  /** The clock as hours:minutes only (Raidtech Edge Hub 0.16.5+). */
  timerShort?: boolean;
  /** A green pulsing dot before the subtitle: something live (Raidtech Edge Hub 0.16.5+). */
  live?: boolean;
  /** A picture behind the pill (e.g. the game's art), fading into the black from left to right (Raidtech Edge Hub 0.16.5+). */
  backdrop?: string;
  /**
   * The view used while the island shares the row with other islands (or dots): fields here replace the island's own,
   * `undefined` removes one. E.g. only the picture and the clock (Raidtech Edge Hub 0.16.5+; ignored before). It may
   * give its own `Custom` too, or remove the island's (0.16.7+). Only a picture left (no text, clock nor button): a round
   * pill, where `progress` runs as a ring around the picture, `badge` sits on it and the "join" / "leave" tones add a
   * small + or − (0.16.7+).
   */
  slim?: Partial<Omit<IslandSpec, "key" | "priority" | "slim">>;
  /** Round buttons on the right. */
  actions?: IslandAction[];
  /**
   * The pill's look: "ring" (a light runs around it: an incoming call), "live" (green glow: someone speaks),
   * "join" (green edge, the face lands with a wave), "leave" (greyed), "danger" (red edge).
   */
  tone?: "ring" | "live" | "join" | "leave" | "danger";
  /** A thin bar emptying in this many ms (how long a pop-up stays; the Edge removes it itself). */
  progress?: number;
  /** A notification: kept in the control panel's recent list. */
  notify?: boolean;
  /** Blurs the text (streamer mode). */
  blur?: boolean;
  /** Part of a game running (a game, a raid): kept, and quiets the others, with "quiet while playing" on. */
  game?: boolean;
  /** Tap on the pill: runs before the interface opens the Edge (e.g. remember which conversation to show). */
  onOpen?: () => void;
  /** No longer called: islands cannot be swiped away since Raidtech Edge Hub 0.16.10 (kept so Edges that give it still build). */
  onDismiss?: () => void;
  /** For a look the building blocks cannot give: drawn inside the pill instead of leading, text and actions. */
  Custom?: ComponentType<{ open(): void }>;
}

export type IslandPriority = "call" | "alert" | "live" | "info";

export type IslandLeading =
  | { faces: IslandPerson[] }
  /**
   * `poster`: portrait like a box cover. `ring` (0–1): a progress ring around a round picture (Raidtech Edge Hub
   * 0.16.5+ for both).
   */
  | { image: string; round?: boolean; poster?: boolean; ring?: number }
  | { icon: () => JSX.Element; color?: string }
  | { meters: IslandMeter[] };

/** Someone in the faces: a green ring while speaking; a hidden speaker moves to the front. */
export interface IslandPerson {
  id: string;
  name: string;
  avatar?: string;
  speaking?: boolean;
}

/** A bar from 0 to 100 (e.g. shield, health). */
export interface IslandMeter {
  value: number;
  color: string;
  label?: string;
}

/** A round button: a tap, or a hold (the interface shows the fill and toasts `holdHint` on a short tap). */
export interface IslandAction {
  id: string;
  icon: () => JSX.Element;
  label: string;
  tone?: "default" | "danger" | "accept" | "leave";
  /** Pressed state (e.g. muted). */
  pressed?: boolean;
  onTap?: () => void;
  onHold?: () => void;
  holdMs?: number;
  holdHint?: string;
  /** Pulses (e.g. Answer). */
  pulse?: boolean;
}

/** The frame a parent Edge draws around its add-on's page: hint buttons and something on the right of its bar. */
export interface AddonFrameProps {
  hints?: AddonHint[];
  right?: ComponentChildren;
  children: ComponentChildren;
}

/** A button in the add-on's frame. */
export interface AddonHint {
  icon: ComponentChildren;
  label: string;
  on?: boolean;
  disabled?: boolean;
  onPress(): void;
}

/** What the parent gives its add-on's page. */
export interface AddonViewProps {
  Frame: ComponentType<AddonFrameProps>;
  inRaid?: boolean;
}

/** What an add-on module's view.js gives to window.RaidtechEdge.registerAddon(): a tab in another Edge, no dock button. */
export interface AddonRegistration {
  /** The add-on's module id (its hub module). */
  id: string;
  /** Id of the Edge it plugs into. */
  parent: string;
  tab: { label: () => string };
  View: ComponentType<AddonViewProps>;
  /** Pill shown by the parent's island when the parent has nothing live; onOpen opens the parent on this tab. */
  Island?: ComponentType<{ onOpen(): void }>;
  /** Its own Edge Island, arbitrated with the others; a tap opens the parent on this tab (Raidtech Edge Hub 0.16+). */
  useIsland?: () => IslandSpec | null | undefined;
}
