import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { resourcePath } from "../../runtime.ts";

type Pending = { resolve: () => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

/**
 * Brings the apps the launcher opens to the front, through front.ps1 (a long-lived PowerShell,
 * started on first use and kept warm). Windows only; failures are never fatal.
 */
export class FrontHelper {
  private child?: ChildProcess;
  private seq = 0;
  private pending = new Map<number, Pending>();

  /** Notes the windows open now: the next `raise` looks for a new one. Call right before launching. */
  snap(): Promise<void> {
    return this.run({ snap: true }, 3000);
  }

  /** Waits for the app's window (new, or of one of these processes / AppUserModelID) and puts it in front. */
  raise(hints: string[], aumid: string | undefined, ms = 8000): Promise<void> {
    return this.run({ raise: true, hints, aumid: aumid ?? "", ms }, ms + 3000);
  }

  /** Starts PowerShell ahead of time, so the first launch is not slower. */
  warm() {
    if (process.platform === "win32") this.ensure();
  }

  close() {
    const c = this.child;
    this.child = undefined;
    c?.stdin?.end();
    setTimeout(() => c?.kill(), 1000).unref();
  }

  private run(cmd: Record<string, unknown>, timeoutMs: number): Promise<void> {
    if (process.platform !== "win32") return Promise.resolve();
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
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", resourcePath("front.ps1")],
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
      let msg: { id?: number; ok?: boolean; error?: string };
      try {
        msg = JSON.parse(line.replace(/^﻿/, ""));
      } catch {
        return;
      }
      const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (!p) return;
      this.pending.delete(msg.id!);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve();
      else p.reject(new Error(msg.error || "failed"));
    });
    return child;
  }
}
