/** Runs the hub from the repo: node src/main.ts [--no-tray]. The executable starts from exe.ts. */
import { runHub } from "./app.ts";
import { installCrashHandlers } from "./crash.ts";
import { createLogger } from "./log.ts";

installCrashHandlers(createLogger("hub"));

runHub({ noTray: process.argv.includes("--no-tray") }).catch((err) => {
  console.error(err);
  process.exit(1);
});
