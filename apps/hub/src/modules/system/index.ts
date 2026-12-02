import os from "node:os";
import { SYSTEM_ID, type SystemStats } from "@raidtech/protocol";
import type { HubModule, ModuleContext } from "../../module.ts";
import { ModuleError } from "../../module.ts";

const INTERVAL_MS = 2000;

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { idle, total };
}

/** Basic PC stats (CPU, RAM, uptime). Pushes "stats" events only while a widget is connected. */
export function createSystemModule(): HubModule {
  let ctx: ModuleContext;
  let timer: NodeJS.Timeout | undefined;
  let prev = cpuTimes();
  let last: SystemStats | undefined;

  function sample(): SystemStats {
    const now = cpuTimes();
    const dTotal = now.total - prev.total;
    const dIdle = now.idle - prev.idle;
    prev = now;
    const cpu = dTotal > 0 ? Math.round((1 - dIdle / dTotal) * 1000) / 10 : 0;
    last = {
      cpu,
      memTotal: os.totalmem(),
      memUsed: os.totalmem() - os.freemem(),
      uptime: Math.round(os.uptime()),
      hostname: os.hostname(),
    };
    return last;
  }

  return {
    info: { id: SYSTEM_ID, name: "Système", version: "0.1.0" },
    start(context) {
      ctx = context;
    },
    stop() {
      clearInterval(timer);
    },
    onClientsChanged(count) {
      if (count > 0 && !timer) {
        timer = setInterval(() => ctx.broadcast("stats", sample()), INTERVAL_MS);
      } else if (count === 0 && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    handle(action) {
      if (action === "stats") return last ?? sample();
      throw new ModuleError(`unknown action "${action}"`);
    },
  };
}
