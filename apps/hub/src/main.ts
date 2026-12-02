import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { HUB_PORT } from "@raidtech/protocol";
import { createLogger, type Logger } from "./log.ts";
import type { HubModule } from "./module.ts";
import { createLauncherModule } from "./modules/launcher/index.ts";
import { createSystemModule } from "./modules/system/index.ts";
import { createUiModule } from "./modules/ui/index.ts";
import { dataDir } from "./paths.ts";
import { startHub } from "./server.ts";

const VERSION = "0.1.0";

/**
 * Third-party modules: <dataDir>/modules/<name>/index.js (or .mjs), default export = HubModule
 * or a factory returning one. They run with the hub's privileges: only install code you trust.
 */
async function loadExternalModules(dir: string, log: Logger): Promise<HubModule[]> {
  if (!fs.existsSync(dir)) return [];
  const found: HubModule[] = [];
  for (const name of fs.readdirSync(dir)) {
    const entry = ["index.js", "index.mjs"].map((f) => path.join(dir, name, f)).find((f) => fs.existsSync(f));
    if (!entry) continue;
    try {
      const mod = await import(pathToFileURL(entry).href);
      const value = typeof mod.default === "function" ? await mod.default() : mod.default;
      if (value?.info?.id && typeof value.handle === "function") {
        found.push(value as HubModule);
        log.info(`external module found: ${name}`);
      } else {
        log.warn(`${entry}: default export is not a HubModule`);
      }
    } catch (err) {
      log.error(`cannot load external module ${entry}:`, err);
    }
  }
  return found;
}

async function main() {
  const log = createLogger();
  const home = dataDir();
  fs.mkdirSync(home, { recursive: true });
  log.info(`Raidtech Edge Hub v${VERSION} — data: ${home}`);

  // Widget UI bundle: RAIDTECH_UI_DIR, else the widget build output of this repo.
  const uiDir = process.env.RAIDTECH_UI_DIR ?? path.resolve(import.meta.dirname, "../../widget/dist/ui");

  const modules: HubModule[] = [
    createUiModule(uiDir),
    createLauncherModule(),
    createSystemModule(),
    ...(await loadExternalModules(path.join(home, "modules"), log)),
  ];

  let hub;
  try {
    hub = await startHub({ port: HUB_PORT, version: VERSION, dataDir: home, modules, log });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EADDRINUSE") {
      log.error(`port ${HUB_PORT} already in use: is another Raidtech Edge Hub already running?`);
      process.exit(1);
    }
    throw err;
  }

  const shutdown = async () => {
    log.info("shutting down…");
    await hub.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
