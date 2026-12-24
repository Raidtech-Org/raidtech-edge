// PC side of the MPV Shim add-on (a tab in EdgeFin): Jellyfin MPV Shim on this PC (running or not, start, show, close)
// and, when the user sets it up, a direct link with its mpv for what Jellyfin's remote control does not cover.
// Play, pause, tracks and the remote's arrows go through EdgeFin, as for every other player.
//
// While a screen is connected: every 3 s, is it running, and is mpv there. Nobody looking: nothing.
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import { tr } from "../../apps/hub/src/i18n.ts";
import { connectMpv, toCommands, type MpvIpc } from "./ipc.ts";
import { findExe, isRunning, PIPE, pipeOf, readConf, setLink, shimDir, signal, startExe } from "./shim.ts";
import { MPV_ID, type MpvAction, type MpvState, type ShimState } from "./types.ts";

const POLL_MS = 3000;
const STARTING_MS = 30_000;

export interface Deps {
  dir: string;
  findExe(): Promise<string | undefined>;
  startExe(exe: string): Promise<void>;
}

export function createShim(overrides: Partial<Deps> = {}): HubModule {
  const deps: Deps = { dir: shimDir(), findExe, startExe, ...overrides };
  let ctx: ModuleContext;
  let exe: string | undefined;
  let running = false;
  /** Asked to start, until then. */
  let startingUntil = 0;
  let restart = false;
  let ipc: MpvIpc | undefined;
  let mpv: MpvState | undefined;
  let timer: NodeJS.Timeout | undefined;
  let looking: Promise<void> | undefined;
  let stopped = true;
  let sent = "";

  const state = (): ShimState => {
    const conf = readConf(deps.dir);
    const pipe = pipeOf(deps.dir, conf);
    return {
      installed: !!exe || running,
      phase: running ? "running" : Date.now() < startingUntil ? "starting" : "stopped",
      deviceId: conf.deviceId,
      name: conf.name,
      link: conf.external ? "external" : !pipe ? "off" : ipc ? "on" : "waiting",
      ours: pipe === PIPE,
      restart: restart && running && !ipc,
      mpv: ipc ? mpv : undefined,
    };
  };
  function push() {
    const s = state();
    const text = JSON.stringify(s);
    if (text === sent) return;
    sent = text;
    ctx.broadcast("state", s);
  }

  async function connect() {
    const pipe = pipeOf(deps.dir, readConf(deps.dir));
    if (ipc || !pipe) return;
    try {
      const link = await connectMpv(
        pipe,
        (s) => {
          mpv = s;
          push();
        },
        () => {
          ipc = undefined;
          mpv = undefined;
          if (!stopped) push();
        },
      );
      if (stopped) return link.close();
      ipc = link;
      restart = false;
    } catch {
      // mpv is not open
    }
  }
  function disconnect() {
    ipc?.close();
    ipc = undefined;
    mpv = undefined;
  }

  function look(): Promise<void> {
    looking ??= (async () => {
      const was = running;
      running = await isRunning(deps.dir);
      if (running) startingUntil = 0;
      // Closed since: the next start reads mpv.conf again.
      if (was && !running) restart = false;
      if (!running && !exe) exe = await deps.findExe();
      if (running) await connect();
    })().finally(() => {
      looking = undefined;
      push();
      schedule();
    });
    return looking;
  }
  function schedule() {
    clearTimeout(timer);
    if (stopped || ctx.clientCount() <= 0) return;
    timer = setTimeout(() => void look(), startingUntil > Date.now() ? 1000 : POLL_MS);
    timer.unref?.();
  }

  return {
    info: { id: MPV_ID, name: "MPV Shim", version: "1.0.0" },

    start(context) {
      ctx = context;
      stopped = false;
      void look();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      disconnect();
    },
    onClientsChanged(count) {
      if (count > 0) return void look();
      clearTimeout(timer);
      disconnect();
    },

    async handle(action, payload) {
      const p = (typeof payload === "object" && payload !== null && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
      switch (action) {
        case "state":
          return state();
        case "start": {
          await look();
          if (running) return state();
          exe ??= await deps.findExe();
          if (!exe) throw new ModuleError(tr("Jellyfin MPV Shim is not installed on this PC", "Jellyfin MPV Shim n'est pas installé sur ce PC"));
          try {
            await deps.startExe(exe);
          } catch (e) {
            ctx.log.warn(`start: ${(e as Error).message}`);
            exe = undefined;
            throw new ModuleError(tr("MPV Shim did not start", "MPV Shim n'a pas démarré"));
          }
          startingUntil = Date.now() + STARTING_MS;
          push();
          schedule();
          return state();
        }
        case "show":
        case "stop": {
          if (!(await signal(deps.dir, action))) throw new ModuleError(tr("MPV Shim does not answer", "MPV Shim ne répond pas"));
          if (action === "stop") {
            startingUntil = 0;
            clearTimeout(timer);
            timer = setTimeout(() => void look(), 1000);
            timer.unref?.();
          }
          return state();
        }
        case "link": {
          if (typeof p.on !== "boolean") throw new ModuleError(tr("Invalid request", "Requête invalide"));
          const conf = readConf(deps.dir);
          if (conf.external) throw new ModuleError(tr("MPV Shim uses a separate mpv: its link is already taken", "MPV Shim utilise un mpv séparé : sa liaison est déjà prise"));
          try {
            setLink(deps.dir, p.on);
          } catch (e) {
            ctx.log.warn(`mpv.conf: ${(e as Error).message}`);
            throw new ModuleError(tr("mpv.conf cannot be changed", "Impossible de modifier mpv.conf"));
          }
          ctx.log.info(p.on ? "direct link added to mpv.conf" : "direct link removed from mpv.conf");
          if (!p.on) disconnect();
          restart = p.on && running;
          await look();
          return state();
        }
        case "mpv": {
          const commands = toCommands(p.action as MpvAction, p.value);
          if (!commands) throw new ModuleError(tr("Invalid request", "Requête invalide"));
          if (!ipc) throw new ModuleError(tr("mpv is not open", "mpv n'est pas ouvert"));
          try {
            for (const c of commands) await ipc.send(c);
          } catch (e) {
            ctx.log.warn(`mpv ${String(p.action)}: ${(e as Error).message}`);
            throw new ModuleError(tr("mpv refused", "mpv a refusé"));
          }
          return null;
        }
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },
  };
}

export default (): HubModule => createShim();
