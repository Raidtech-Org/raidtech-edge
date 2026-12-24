import { spawn, type ChildProcess } from "node:child_process";
import readline from "node:readline";
import { tr } from "../../i18n.ts";
import { resourcePath } from "../../runtime.ts";

type Pending = { resolve: () => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

/**
 * Types messages into the Discord desktop app through keys.ps1 (a long-lived STA PowerShell,
 * started on first use). Windows only.
 */
export class DiscordKeyboard {
  private child?: ChildProcess;
  private seq = 0;
  private pending = new Map<number, Pending>();
  /** Pipe EdgeCord is connected to: its owner is the Discord to act on, when several are installed or running. */
  pipe = 0;

  /** Pastes `text` + Enter into Discord, then gives the focus back to the app the user was in. */
  send(text: string, timeoutMs = 10_000): Promise<void> {
    return this.run({ text }, timeoutMs);
  }

  /** Notes the app the user is in now (not iCUE, which a touch on the Edge focuses): the next `send` gives it back. */
  remember(timeoutMs = 5000): Promise<void> {
    return this.run({ remember: true }, timeoutMs);
  }

  /** Brings the Discord window to the front. */
  focus(timeoutMs = 5000): Promise<void> {
    return this.run({ focus: true }, timeoutMs);
  }

  /** Opens a discord:// link in the Discord we are connected to (Windows may give those links to another one). */
  open(url: string, timeoutMs = 5000): Promise<void> {
    return this.run({ open: url }, timeoutMs);
  }

  /** Declines Discord's incoming call (Esc in its window), then gives the focus back. */
  decline(timeoutMs = 6000): Promise<void> {
    return this.run({ decline: true }, timeoutMs);
  }

  private run(cmd: Record<string, unknown>, timeoutMs: number): Promise<void> {
    if (process.platform !== "win32") return Promise.reject(new Error(tr("only available on Windows", "disponible uniquement sous Windows")));
    const child = this.ensure();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(tr("Discord did not answer in time", "Discord n'a pas répondu à temps")));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin!.write(JSON.stringify({ id, pipe: this.pipe, ...cmd }) + "\n");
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
    const script = resourcePath("keys.ps1");
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-WindowStyle", "Hidden", "-File", script],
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
    // Could not start (or be stopped): the next message starts a new one.
    child.on("error", (err) => {
      if (this.child === child) this.child = undefined;
      failAll(err);
    });
    // Writing to a helper that just died: its "exit" already fails what waits.
    child.stdin!.on("error", () => {});
    child.on("exit", () => {
      if (this.child === child) this.child = undefined;
      failAll(new Error(tr("keyboard helper stopped", "assistant clavier arrêté")));
    });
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
      else p.reject(new Error(friendly(msg.error)));
    });
    return child;
  }
}

function friendly(error = ""): string {
  if (/draft/i.test(error)) return tr("Your unfinished message in Discord could not be put back: it is in the clipboard, paste it (Ctrl+V)", "Ton message en cours dans Discord n'a pas pu être remis : il est dans le presse-papiers, colle-le (Ctrl+V)");
  if (/not found/i.test(error)) return tr("Discord window not found: open Discord on the PC", "Fenêtre Discord introuvable : ouvre Discord sur le PC");
  if (/front|focus/i.test(error)) return tr("Cannot bring Discord to the front (game running as administrator?)", "Impossible de passer Discord au premier plan (jeu en administrateur ?)");
  return error || tr("cannot send", "envoi impossible");
}
