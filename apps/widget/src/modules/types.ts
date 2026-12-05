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
  Island?: ComponentType<{ onOpen(): void }>;
  /** Brand color (CSS color) of its tile in the Edges app (Raidtech Edge Hub 0.12.4+; ignored before). */
  color?: string;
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
}
