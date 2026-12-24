/**
 * What the hub gives the PC side of installed modules (globalThis.RaidtechEdgeHub), so they share its
 * language and helpers instead of bundling their own copies. Modules built from this repo
 * (modules/build.mjs) have their imports of i18n.ts, module.ts and runtime.ts mapped onto it.
 */
import { MODULE_SDK } from "@raidtech/protocol";
import { getLang, onLangChange, tr } from "./i18n.ts";
import { ModuleError } from "./module.ts";
import { isExe } from "./runtime.ts";
import type { ScreenAside } from "./screen/aside.ts";
import type { ScreenWindows } from "./screen/windows.ts";

export interface HubSdk {
  sdk: number;
  hubVersion: string;
  i18n: { tr: typeof tr; getLang: typeof getLang; onLangChange: typeof onLangChange };
  module: { ModuleError: typeof ModuleError };
  runtime: { isExe: typeof isExe };
  /** Hub 0.16.31+: steps the hub's window on the XENEON EDGE aside for another program's window (see screen/aside.ts). */
  screen?: ScreenAside;
  /** Hub 0.16.34+: other programs' windows, full screen on the XENEON EDGE and back (see screen/windows.ts). */
  windows?: ScreenWindows;
}

declare global {
  // eslint-disable-next-line no-var
  var RaidtechEdgeHub: HubSdk | undefined;
}

export function installHubSdk(hubVersion: string, screen?: ScreenAside, windows?: ScreenWindows) {
  globalThis.RaidtechEdgeHub = {
    sdk: MODULE_SDK,
    hubVersion,
    i18n: { tr, getLang, onLangChange },
    module: { ModuleError },
    runtime: { isExe },
    ...(screen ? { screen } : {}),
    ...(windows ? { windows } : {}),
  };
}
