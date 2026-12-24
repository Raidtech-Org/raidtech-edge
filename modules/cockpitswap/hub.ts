// PC side of CockpitSwap: finds the Spooner Systems the user installed, starts it, and steps the hub's window on the
// Xeneon aside so its own window shows there. A swipe from the strip left on the dock's side brings the hub back
// (the hub does that itself); so does closing Spooner Systems. Set to a floating window, it does not go to the
// Xeneon by itself: the hub puts that window there and back (RaidtechEdgeHub.windows, hub 0.16.34 or newer).
//
// Kept in ctx.dir\cockpitswap.json: the exe's path (found or picked). The Edge only sends action names: the hub only
// ever runs the SpoonerSystems.exe it found or the user picked in a Windows dialog.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tr } from "../../apps/hub/src/i18n.ts";
import { ModuleError, type HubModule, type ModuleContext } from "../../apps/hub/src/module.ts";
import type { ScreenAside } from "../../apps/hub/src/screen/aside.ts";
import type { ScreenWindows } from "../../apps/hub/src/screen/windows.ts";
import { SITE, appRoot, findSpooner, isSpoonerExe, listsSpooner, readWindowMode, searchRoots } from "./spooner.ts";
import { COCKPITSWAP_ID, type CockpitState } from "./types.ts";

const POLL_MS = 3000;
/** How long Spooner Systems may take to start before we give up waiting for it. */
const START_WAIT_MS = 30_000;
/** After its process shows up, the time its window needs to fill the Xeneon. */
const SETTLE_MS = 1500;
/** How long its floating window may take to open once it runs. */
const WINDOW_WAIT_MS = 15_000;

export interface Deps {
  /** The hub's window on the Xeneon (undefined on hubs older than 0.16.31). */
  screen(): ScreenAside | undefined;
  /** Moves another program's window (undefined on hubs older than 0.16.34). */
  windows(): ScreenWindows | undefined;
  /** Is SpoonerSystems.exe running? Rejects when it cannot tell. */
  running(): Promise<boolean>;
  /** The path of the running SpoonerSystems.exe, if any. */
  runningPath(): Promise<string | undefined>;
  find(): string | undefined;
  exists(p: string): boolean;
  readMode(exe: string): CockpitState["mode"];
  /** Starts it on its own (detached), in its app folder. */
  launch(exe: string): void;
  /** Opens Spooner Systems' official page in the default browser. */
  openSite(): void;
  /** Windows' file dialog on the main screen; the chosen file, or undefined. */
  pick(): Promise<string | undefined>;
  wait(ms: number): Promise<void>;
  now(): number;
}

function run(file: string, args: string[], ms = 8000): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(file, args, { windowsHide: true, timeout: ms }, (err, out) => (err ? reject(err) : resolve(String(out)))),
  );
}

const PICK = `Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0 }
$owner.Show(); $owner.Activate()
$d = New-Object System.Windows.Forms.OpenFileDialog -Property @{ Filter = 'SpoonerSystems.exe|SpoonerSystems.exe'; Title = 'Spooner Systems: bin\\SpoonerSystems.exe' }
if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.FileName) }
$owner.Close()`;

export const realDeps: Deps = {
  screen: () => globalThis.RaidtechEdgeHub?.screen,
  windows: () => globalThis.RaidtechEdgeHub?.windows,
  async running() {
    return listsSpooner(await run("tasklist.exe", ["/FI", "IMAGENAME eq SpoonerSystems.exe", "/FO", "CSV", "/NH"]));
  },
  async runningPath() {
    try {
      const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Get-Process SpoonerSystems -ErrorAction Stop | Select-Object -First 1).Path"]);
      return out.trim() || undefined;
    } catch {
      return undefined;
    }
  },
  find: () => findSpooner(searchRoots()),
  exists: fs.existsSync,
  readMode: (exe) => readWindowMode(exe),
  launch(exe) {
    const child = spawn(exe, [], { cwd: appRoot(exe), detached: true, stdio: "ignore", windowsHide: false });
    child.on("error", () => {});
    child.unref();
  },
  openSite() {
    const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", SITE], { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
  },
  async pick() {
    try {
      const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", PICK], 10 * 60_000);
      return out.trim() || undefined;
    } catch {
      return undefined;
    }
  },
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: Date.now,
};

export function createCockpitSwapModule(deps: Deps = realDeps): HubModule {
  let ctx: ModuleContext | undefined;
  let exe: string | undefined;
  let running = false;
  let starting = false;
  let clients = 0;
  let timer: NodeJS.Timeout | undefined;
  const unsubscribe: (() => void)[] = [];
  let missed = 0;

  const file = () => (ctx ? path.join(ctx.dir, "cockpitswap.json") : "");
  const save = () => {
    if (!ctx) return;
    fs.mkdirSync(ctx.dir, { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(exe ? { exe } : {}));
  };
  const load = () => {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), "utf8"))?.exe;
      if (isSpoonerExe(saved, deps.exists)) exe = saved;
    } catch {
      /* first start */
    }
  };

  const aside = () => {
    const s = deps.screen()?.state();
    return !!s?.aside && s.owner === COCKPITSWAP_ID;
  };
  const canPlace = () => !!deps.windows()?.available();
  const state = (): CockpitState => ({
    screen: !!deps.screen()?.available(),
    found: !!exe,
    ...(exe ? { folder: path.basename(appRoot(exe)) } : {}),
    running,
    ...(exe ? { mode: deps.readMode(exe) } : {}),
    canPlace: canPlace(),
    placed: deps.windows()?.state().owner === COCKPITSWAP_ID,
    aside: aside(),
    starting,
  });
  const push = () => ctx?.broadcast("state", state());

  /** Remembers where it is: the saved path, the running copy, then a look in the usual folders. */
  const locate = async () => {
    if (exe && deps.exists(exe)) return;
    exe = undefined;
    const live = running ? await deps.runningPath() : undefined;
    const found = isSpoonerExe(live, deps.exists) ? live : deps.find();
    if (found) {
      exe = found;
      ctx?.log.info(`Spooner Systems found: ${found}`);
      save();
    }
  };

  const poll = async () => {
    let now: boolean;
    try {
      now = await deps.running();
    } catch {
      return; // could not tell: keep what we knew
    }
    const changed = now !== running;
    running = now;
    // Closed while our window was aside for it: come back (two misses in a row, a restart is not a close).
    if (!now && aside() && !starting) {
      if (++missed >= 2) {
        ctx?.log.info("Spooner Systems closed: the hub's window comes back");
        deps.screen()?.comeBack(COCKPITSWAP_ID);
      }
    } else missed = 0;
    if (changed) {
      if (now && !exe) await locate();
      push();
    }
  };

  const schedule = () => {
    const want = clients > 0 || aside();
    if (want && !timer) {
      timer = setInterval(() => void poll(), POLL_MS);
      void poll();
    } else if (!want && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  /** Its floating window, full screen on the Xeneon (still there after a swipe: only shown again). */
  const placeWindow = async (windows: ScreenWindows, from: string) => {
    if (windows.show(COCKPITSWAP_ID)) return;
    const until = deps.now() + WINDOW_WAIT_MS;
    for (;;) {
      const mine = (await windows.list()).find((w) => w.exe?.toLowerCase() === from.toLowerCase());
      if (mine) return void (await windows.send(COCKPITSWAP_ID, mine.id));
      if (deps.now() >= until)
        throw new ModuleError(tr("The window of Spooner Systems did not open.", "La fenêtre de Spooner Systems ne s'est pas ouverte."));
      await deps.wait(500);
    }
  };

  const swap = async () => {
    const screen = deps.screen();
    if (!screen?.available())
      throw new ModuleError(
        tr(
          "Only with the hub's own window on the Xeneon (tray menu: Show on the XENEON EDGE), not in iCUE.",
          "Seulement avec la fenêtre du hub sur le Xeneon (menu de l'icône : Afficher sur le XENEON EDGE), pas dans iCUE.",
        ),
      );
    await locate();
    if (!exe)
      throw new ModuleError(tr("Spooner Systems is not on this PC yet.", "Spooner Systems n'est pas encore sur ce PC."));
    const floating = deps.readMode(exe) === "window";
    const windows = floating && canPlace() ? deps.windows() : undefined;
    if (floating && !windows)
      throw new ModuleError(
        tr(
          "Spooner Systems is set to a floating window: in its Settings > GENERAL > SCREEN, choose FILL THE SCREEN or AUTOMATIC.",
          "Spooner Systems est réglé en fenêtre flottante : dans ses Settings > GENERAL > SCREEN, choisis FILL THE SCREEN ou AUTOMATIC.",
        ),
      );
    if (!running) {
      try {
        running = await deps.running();
      } catch {
        /* launch anyway: a second copy quits at once */
      }
    }
    if (!running) {
      starting = true;
      push();
      ctx?.log.info(`starting Spooner Systems: ${exe}`);
      deps.launch(exe);
      try {
        const until = deps.now() + START_WAIT_MS;
        while (deps.now() < until) {
          await deps.wait(1000);
          if (await deps.running().catch(() => false)) {
            running = true;
            break;
          }
        }
        if (!running)
          throw new ModuleError(tr("Spooner Systems did not start.", "Spooner Systems ne s'est pas lancé."));
        if (!floating) await deps.wait(SETTLE_MS);
      } finally {
        starting = false;
      }
    }
    missed = 0;
    if (windows) await placeWindow(windows, exe);
    else screen.stepAside(COCKPITSWAP_ID);
    schedule();
    push();
    return state();
  };

  return {
    info: { id: COCKPITSWAP_ID, name: "CockpitSwap", version: "1.1.0" },
    start(context) {
      ctx = context;
      load();
      const changed = () => {
        schedule();
        push();
      };
      const offs = [deps.screen()?.onChange(changed), deps.windows()?.onChange(changed)];
      for (const off of offs) if (off) unsubscribe.push(off);
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      for (const off of unsubscribe.splice(0)) off();
      await deps.windows()?.giveBack(COCKPITSWAP_ID).catch(() => {}); // the hub itself is stopping: it gives it back too
      if (aside()) deps.screen()?.comeBack(COCKPITSWAP_ID);
    },
    onClientsChanged(count) {
      clients = count;
      schedule();
    },
    async handle(action) {
      switch (action) {
        case "state":
          if (!exe) await locate();
          return state();
        case "swap":
          return swap();
        case "back":
          await deps.windows()?.giveBack(COCKPITSWAP_ID);
          return state();
        case "site":
          deps.openSite();
          return state();
        case "find":
          exe = undefined;
          await locate();
          push();
          return state();
        case "browse": {
          const picked = await deps.pick();
          if (picked !== undefined) {
            if (!isSpoonerExe(picked, deps.exists))
              throw new ModuleError(tr("That is not SpoonerSystems.exe.", "Ce n'est pas SpoonerSystems.exe."));
            exe = picked;
            save();
            push();
          }
          return state();
        }
        default:
          throw new ModuleError(tr(`unknown action "${action}"`, `action inconnue « ${action} »`));
      }
    },
  };
}

export default createCockpitSwapModule;
