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
  /** Hook: true shows a red dot on the module's dock button and home card (e.g. Discord mic cut). */
  useAlert?: () => boolean;
}
