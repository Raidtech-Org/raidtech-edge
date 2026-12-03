import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { resourcePath } from "../../runtime.ts";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

/** Something that answers the helper's commands (media.ps1, or a fake in tests). */
export interface MediaBackend {
  request<T = unknown>(cmd: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  close(): void;
}

/**
 * media.ps1: a long-lived Windows PowerShell that reads the PC's media sessions and volume mixer.
 * Started on first use, restarted on the next request if it dies. Windows only.
 */
export class MediaHelper implements MediaBackend {
  private child?: ChildProcess;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private artDir: string;
  private onLog: (line: string) => void;

  /** @param artDir where the helper writes the artwork it reads. */
  constructor(artDir: string, onLog: (line: string) => void = () => {}) {
    this.artDir = artDir;
    this.onLog = onLog;
  }

  request<T = unknown>(cmd: Record<string, unknown>, timeoutMs = 8000): Promise<T> {
    if (process.platform !== "win32") return Promise.reject(new Error("Windows only"));
    const child = this.ensure();
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("media helper timeout"));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.stdin!.write(JSON.stringify({ id, ...cmd }) + "\n");
    });
  }

  close() {
    const c = this.child;
    this.child = undefined;
    c?.stdin?.end();
    setTimeout(() => c?.kill(), 1000).unref();
  }

  private ensure(): ChildProcess {
    if (this.child) return this.child;
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", resourcePath("media.ps1"), this.artDir],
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
    child.on("exit", (code) => {
      if (this.child === child) this.child = undefined;
      failAll(new Error(`media helper stopped (${code})`));
    });
    child.stdin!.on("error", () => {});
    readline.createInterface({ input: child.stderr! }).on("line", (line) => line.trim() && this.onLog(line));
    readline.createInterface({ input: child.stdout! }).on("line", (line) => {
      let msg: { id?: number; ok?: boolean; data?: unknown; error?: string };
      try {
        msg = JSON.parse(line.replace(/^﻿/, ""));
      } catch {
        return;
      }
      const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (!p) return;
      this.pending.delete(msg.id!);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.data ?? null);
      else p.reject(new Error(msg.error || "failed"));
    });
    return child;
  }
}
