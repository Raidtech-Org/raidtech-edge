/**
 * What the hub gives the PC side of installed modules (globalThis.RaidtechEdgeHub), so they share its
 * language and helpers instead of bundling their own copies. Modules built from this repo
 * (modules/build.mjs) have their imports of i18n.ts, module.ts and runtime.ts mapped onto it.
 */
import { MODULE_SDK } from "@raidtech/protocol";
import { getLang, onLangChange, tr } from "./i18n.ts";
import { ModuleError } from "./module.ts";
import { isExe } from "./runtime.ts";

export interface HubSdk {
  sdk: number;
  hubVersion: string;
  i18n: { tr: typeof tr; getLang: typeof getLang; onLangChange: typeof onLangChange };
  module: { ModuleError: typeof ModuleError };
  runtime: { isExe: typeof isExe };
}

declare global {
  // eslint-disable-next-line no-var
  var RaidtechEdgeHub: HubSdk | undefined;
}

export function installHubSdk(hubVersion: string) {
  globalThis.RaidtechEdgeHub = {
    sdk: MODULE_SDK,
    hubVersion,
    i18n: { tr, getLang, onLangChange },
    module: { ModuleError },
    runtime: { isExe },
  };
}
