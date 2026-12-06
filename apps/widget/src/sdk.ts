/**
 * window.RaidtechEdge: what the interface gives the Edge side of installed modules.
 *
 * A module's view.js is a classic script that finds Preact, the hub connection, the language and the shared
 * pieces of the interface here instead of bundling its own copies (one Preact, one hub connection, same look),
 * then calls register() (an add-on module calls registerAddon(): see addons.ts). Modules built from this repo
 * (modules/build.mjs) have their imports of these files mapped onto `libs` automatically.
 */
import * as preact from "preact";
import * as preactHooks from "preact/hooks";
import * as jsxRuntime from "preact/jsx-runtime";
import { MODULE_SDK } from "@raidtech/protocol";
import * as addons from "./addons.ts";
import * as hooks from "./hooks.ts";
import * as hubLib from "./hub.ts";
import * as i18n from "./i18n.ts";
import * as icons from "./icons.tsx";
import * as nav from "./shell/nav.ts";
import * as slider from "./shell/Slider.tsx";
import type { AddonRegistration, ModuleRegistration } from "./modules/types.ts";
import { registerFromPackage } from "./packages.ts";

export interface EdgeSdk {
  sdk: number;
  /** Shared libraries, by import name. */
  libs: Record<string, unknown>;
  register(def: ModuleRegistration): void;
  /** For an add-on module: a tab in its parent Edge instead of a module of its own (no dock button). */
  registerAddon(def: AddonRegistration): void;
  /**
   * Raidtech Edge Hub 0.16.14+: an add-on's notification islands (useIsland with `notify`) show while its parent Edge
   * is on screen too, so the parent no longer draws them itself.
   */
  addonIslandsInParent?: boolean;
}

declare global {
  interface Window {
    RaidtechEdge?: EdgeSdk;
  }
}

export const SDK_LIBS = {
  preact,
  "preact/hooks": preactHooks,
  "preact/jsx-runtime": jsxRuntime,
  addons,
  hub: hubLib,
  hooks,
  i18n,
  icons,
  nav,
  slider,
};

export function installSdk() {
  window.RaidtechEdge = { sdk: MODULE_SDK, libs: SDK_LIBS, register: registerFromPackage, registerAddon: addons.registerAddon, addonIslandsInParent: true };
}
