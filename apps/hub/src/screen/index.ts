import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Logger } from "../log.ts";
import { resourcePath } from "../runtime.ts";
import type { PlacedWindow, WindowsTarget } from "./windows.ts";

export interface ScreenOptions {
  /** Page shown on the XENEON EDGE (served by the hub). */
  url: string;
  /** Hub data folder: the WebView2 profile goes in <dataDir>\webview2. */
  dataDir: string;
  /** The mouse cannot go onto the XENEON EDGE while the window is on it (touch still works). */
  blockMouse?: boolean;
  /** The user swiped the strip of a window stepped aside: it is back in full. */
  onSwipeBack?: () => void;
  /** Something happened to the other program's window placed there (see windows.ts). */
  onWindowEvent?: (e: { event?: string; reason?: string; window?: PlacedWindow; error?: string; title?: string }) => void;
  /** The helper crashed and starts again: what it was asked before is forgotten. */
  onRestart?: () => void;
  log: Logger;
}

export interface EdgeScreen extends WindowsTarget {
  setBlockMouse(on: boolean): void;
  /** Steps aside for another program's window (a thin strip stays on the dock's side), or back in full. */
  setAside(on: boolean): void;
  close(): void;
}

/** True when CORSAIR iCUE is installed (C:\Program Files\Corsair\<…iCUE…>\iCUE.exe). */
export function isIcueInstalled(programFiles = process.env.ProgramFiles ?? "C:\\Program Files"): boolean {
  const corsair = path.join(programFiles, "Corsair");
  try {
    return fs
      .readdirSync(corsair, { withFileTypes: true })
      .some((d) => d.isDirectory() && /icue/i.test(d.name) && fs.existsSync(path.join(corsair, d.name, "iCUE.exe")));
  } catch {
    return false;
  }
}

/** After this many crashes within RESTART_WINDOW_MS, stop restarting (WebView2 missing, broken install…). */
const MAX_RESTARTS = 5;
const RESTART_WINDOW_MS = 60_000;
/** How long the helper may take to answer about a window (the first list reads every icon). */
const WINDOW_OP_MS = 12_000;

/** Where the helper notes what a window was before it placed it, to give it back whatever happens. */
const journalPath = (dataDir: string) => path.join(dataDir, "placed-window.txt");

/**
 * Gives back the window that a killed hub left without its frame on the XENEON EDGE, if any. The helper does it itself
 * when it starts; this is for the uninstaller, after which nothing starts again.
 */
export function recoverPlacedWindow(dataDir: string): Promise<void> {
  const journal = journalPath(dataDir);
  if (process.platform !== "win32" || !fs.existsSync(journal)) return Promise.resolve();
  const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-File", resourcePath("screen/screen.ps1"), "-Recover", "-Journal", journal];
  return new Promise((resolve) => execFile("powershell.exe", args, { windowsHide: true, timeout: 20_000 }, () => resolve()));
}

/**
 * Shows the interface on the XENEON EDGE in a WebView2 window, without iCUE.
 * Implemented as a PowerShell/WinForms helper (screen.ps1 + EdgeScreen.cs), like the tray icon,
 * so the hub needs no native Node addon. Restarted when it crashes. Undefined when not on Windows.
 */
export function startScreen(opts: ScreenOptions): EdgeScreen | undefined {
  if (process.platform !== "win32") return undefined;
  const { log } = opts;
  const script = resourcePath("screen/screen.ps1");
  let child: ChildProcess | undefined;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let blockMouse = !!opts.blockMouse;
  let aside = false;
  const crashes: number[] = [];
  let seq = 0;
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }>();
  const failAll = () => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error("failed"));
    }
    pending.clear();
  };
  const onWindowLine = (json: string) => {
    let msg: { id?: number; data?: unknown; error?: string; event?: string };
    try {
      msg = JSON.parse(json);
    } catch {
      return;
    }
    if (msg.id === undefined) return opts.onWindowEvent?.(msg);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.data);
  };
  const send = (msg: object) => {
    if (child?.stdin?.writable) child.stdin.write(JSON.stringify(msg) + "\n");
  };

  const launch = () => {
    const proc = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-STA",
        "-WindowStyle",
        "Hidden",
        "-File",
        script,
        "-Url",
        opts.url,
        "-Data",
        path.join(opts.dataDir, "webview2"),
        "-Journal",
        journalPath(opts.dataDir),
      ],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    child = proc;
    proc.stdin?.on("error", () => {}); // helper gone: the exit handler restarts it
    if (blockMouse) send({ blockMouse });
    if (aside) send({ aside });
    proc.on("error", (err) => log.warn(`screen unavailable: ${err.message}`));
    proc.stderr?.on("data", (d) => log.warn(`screen: ${String(d).trim()}`));
    readline.createInterface({ input: proc.stdout! }).on("line", (line) => {
      const text = line.trim();
      if (text.startsWith("fatal ")) log.error(`screen: ${text.slice(6)}`);
      else if (text.startsWith("log ")) log.info(text.slice(4));
      else if (text.startsWith("win ")) onWindowLine(text.slice(4));
      else if (text === "swipe-back") {
        aside = false;
        opts.onSwipeBack?.();
      }
    });
    proc.on("exit", (code) => {
      if (child !== proc) return;
      child = undefined;
      failAll();
      if (closed) return;
      const now = Date.now();
      crashes.push(now);
      while (crashes.length && now - crashes[0]! > RESTART_WINDOW_MS) crashes.shift();
      if (crashes.length > MAX_RESTARTS) {
        log.error(`screen helper keeps exiting (code ${code}), not restarting it`);
        return;
      }
      log.warn(`screen helper exited (code ${code}), restarting`);
      timer = setTimeout(() => {
        launch();
        opts.onRestart?.();
      }, 2000);
    });
  };

  launch();
  log.info("showing the interface on the XENEON EDGE");

  return {
    setBlockMouse(on) {
      blockMouse = on;
      send({ blockMouse });
    },
    setAside(on) {
      aside = on;
      send({ aside });
    },
    windowOp(op, arg = {}) {
      if (!child) return Promise.reject(new Error("screen"));
      const id = ++seq;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error("hung"));
        }, WINDOW_OP_MS);
        pending.set(id, { resolve, reject, timer });
        send({ win: { id, op, window: arg.window ?? "", text: arg.text ?? "" } });
      });
    },
    close() {
      closed = true;
      failAll();
      clearTimeout(timer);
      const c = child;
      child = undefined;
      c?.stdin?.end(); // the helper gives back the window it placed, closes its own and exits when stdin closes
      setTimeout(() => c?.kill(), 2500).unref();
    },
  };
}
