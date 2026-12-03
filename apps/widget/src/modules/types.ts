import type { ComponentType, JSX } from "preact";

/**
 * The widget-side half of a module. Register it in ./registry.ts.
 * If `hubModule` is set, the shell shows a friendly "start the hub" screen
 * instead of the view while that hub module is unavailable.
 */
export interface WidgetModule {
  id: string;
  name: string;
  icon: () => JSX.Element;
  hubModule?: string;
  View: ComponentType;
  /** Hook: shows a red dot (true) or a red badge with an icon on the module's dock button and home card (e.g. Discord mic cut). */
  useAlert?: () => ModuleAlert;
}

/** false: nothing; true: a red dot; an icon: a red badge with that icon (key: replays its pop-in when it changes). */
export type ModuleAlert = boolean | { icon: () => JSX.Element; key: string; label?: string };
