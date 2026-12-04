/**
 * window.RaidtechEdge: what the interface gives the Edge side of installed modules.
 *
 * A module's view.js is a classic script that finds Preact, the hub connection, the language and the shared
 * pieces of the interface here instead of bundling its own copies (one Preact, one hub connection, same look),
 * then calls register(). Modules built from this repo (modules/build.mjs) have their imports of these files
 * mapped onto `libs` automatically.
 */
import * as preact from "preact";
import * as preactHooks from "preact/hooks";
import * as jsxRuntime from "preact/jsx-runtime";
import { MODULE_SDK } from "@raidtech/protocol";
import * as hooks from "./hooks.ts";
import * as hubLib from "./hub.ts";
import * as i18n from "./i18n.ts";
import * as icons from "./icons.tsx";
import * as nav from "./shell/nav.ts";
import * as slider from "./shell/Slider.tsx";
import type { ModuleRegistration } from "./modules/types.ts";
import { registerFromPackage } from "./packages.ts";

export interface EdgeSdk {
  sdk: number;
  /** Shared libraries, by import name. */
  libs: Record<string, unknown>;
  register(def: ModuleRegistration): void;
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
  hub: hubLib,
  hooks,
  i18n,
  icons,
  nav,
  slider,
};

export function installSdk() {
  window.RaidtechEdge = { sdk: MODULE_SDK, libs: SDK_LIBS, register: registerFromPackage };
}
