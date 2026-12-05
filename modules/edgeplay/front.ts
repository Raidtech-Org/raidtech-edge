import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { resourcePath } from "../../apps/hub/src/runtime.ts";

/** How to recognize a game's windows. */
export interface WindowMatch {
  /** Install folders: a window is the game's when its process runs from inside one of them. */
  dirs: string[];
}

type Pending = { resolve: (value: number) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

/**
 * Tells whether a game runs and brings its window to the front, through front.ps1 (a long-lived PowerShell,
 * started on first use and kept warm). Windows only; failures are never fatal.
 */
export class FrontHelper {
  private child?: ChildProcess;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private readonly script: string;
  /** Set by close(): from then on every call answers at once and PowerShell is never started again. */
  private closed = false;

  constructor(script = resourcePath("front.ps1")) {
    this.script = script;
  }

  /**
   * If the game is already open, puts its window in front (restored if minimized) instead of launching it again.
   * "focused": done; "closed": no window of it (launch it); "failed": open but Windows refused (do not launch twice).
   */
  focus(match: WindowMatch): Promise<"focused" | "closed" | "failed"> {
    if (process.platform !== "win32" || this.closed) return Promise.resolve("closed");
    return this.run({ focus: true, ...match }, 5000).then(
      () => "focused" as const,
      (err: Error) => (/not open/.test(err.message) ? ("closed" as const) : ("failed" as const)),
    );
  }

  /** Notes the windows open now: the next `raise` looks for a new one. Call right before launching. */
  snap(): Promise<void> {
    return this.run({ snap: true }, 3000).then(() => {});
  }

  /** Waits for the app's window (new, or one of its own) and puts it in front. */
  raise(match: WindowMatch, ms = 8000): Promise<void> {
    return this.run({ raise: true, ...match, ms }, ms + 3000).then(() => {});
  }

  /** Index of the first folder of `dirs` with a running process inside it, -1 for none (or not on Windows). */
  running(dirs: string[]): Promise<number> {
    if (process.platform !== "win32" || dirs.length === 0) return Promise.resolve(-1);
    return this.run({ running: true, dirs }, 5000);
  }

  /** Starts PowerShell ahead of time, so the first launch is not slower. */
  warm() {
    if (process.platform === "win32" && !this.closed) this.ensure();
  }

  close() {
    this.closed = true;
    const c = this.child;
    this.child = undefined;
    c?.stdin?.end();
    setTimeout(() => c?.kill(), 1000).unref();
  }

  private run(cmd: Record<string, unknown>, timeoutMs: number): Promise<number> {
    if (process.platform !== "win32" || this.closed) return Promise.resolve(-1);
    const child = this.ensure();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("front helper timeout"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin!.write(JSON.stringify({ id, ...cmd }) + "\n");
    });
  }

  private ensure(): ChildProcess {
    if (this.child) return this.child;
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", this.script],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    this.child = child;
    const failAll = (err: Error) => {
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      this.pending.clear();
    };
    child.on("error", (err) => failAll(err));
    child.on("exit", () => {
      if (this.child === child) this.child = undefined;
      failAll(new Error("front helper stopped"));
    });
    child.stdin!.on("error", () => {});
    readline.createInterface({ input: child.stdout! }).on("line", (line) => {
      let msg: { id?: number; ok?: boolean; error?: string; value?: number };
      try {
        msg = JSON.parse(line.replace(/^﻿/, ""));
      } catch {
        return;
      }
      const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (!p) return;
      this.pending.delete(msg.id!);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(typeof msg.value === "number" ? msg.value : -1);
      else p.reject(new Error(msg.error || "failed"));
    });
    return child;
  }
}
