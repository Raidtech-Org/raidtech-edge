import { execFile } from "node:child_process";
import path from "node:path";
import { isExe } from "./runtime.ts";

/** "Start with Windows" = a value under HKCU\...\Run (per user, no admin rights). */
const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const VALUE = "RaidtechEdgeHub";

export function reg(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile("reg.exe", args, { windowsHide: true }, (err, stdout) => resolve({ ok: !err, out: stdout }));
  });
}

/**
 * Command that starts the hub in the background, without any console window.
 * - Executable: the exe itself (it has no console).
 * - Repo: conhost.exe --headless runs node with a hidden pseudo-console.
 */
export function backgroundCommand(): string[] {
  if (isExe()) return [process.execPath];
  const conhost = path.join(process.env.WINDIR ?? "C:\\Windows", "System32", "conhost.exe");
  return [conhost, "--headless", process.execPath, path.join(import.meta.dirname, "main.ts")];
}

const quote = (s: string) => `"${s}"`;

export async function isAutostartEnabled(): Promise<boolean> {
  return (await reg(["query", RUN_KEY, "/v", VALUE])).ok;
}

export async function setAutostart(enabled: boolean, command: string[] = backgroundCommand()): Promise<void> {
  if (enabled) {
    const res = await reg(["add", RUN_KEY, "/v", VALUE, "/t", "REG_SZ", "/d", command.map(quote).join(" "), "/f"]);
    if (!res.ok) throw new Error("cannot write the Run registry key");
  } else {
    await reg(["delete", RUN_KEY, "/v", VALUE, "/f"]);
  }
}
