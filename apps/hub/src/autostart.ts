import { execFile } from "node:child_process";
import path from "node:path";

/** "Start with Windows" = a value under HKCU\...\Run (per user, no admin rights). */
const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const VALUE = "RaidtechEdgeHub";

function reg(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile("reg.exe", args, { windowsHide: true }, (err, stdout) => resolve({ ok: !err, out: stdout }));
  });
}

/**
 * Command that starts the hub in the background, without any console window:
 * conhost.exe --headless runs node with a hidden pseudo-console.
 */
export function backgroundCommand(entry: string): { file: string; args: string[] } {
  const conhost = path.join(process.env.WINDIR ?? "C:\\Windows", "System32", "conhost.exe");
  return { file: conhost, args: ["--headless", process.execPath, entry] };
}

const quote = (s: string) => `"${s}"`;

export async function isAutostartEnabled(): Promise<boolean> {
  return (await reg(["query", RUN_KEY, "/v", VALUE])).ok;
}

export async function setAutostart(enabled: boolean, entry: string): Promise<void> {
  if (enabled) {
    const { file, args } = backgroundCommand(entry);
    const data = [file, ...args].map(quote).join(" ");
    const res = await reg(["add", RUN_KEY, "/v", VALUE, "/t", "REG_SZ", "/d", data, "/f"]);
    if (!res.ok) throw new Error("cannot write the Run registry key");
  } else {
    await reg(["delete", RUN_KEY, "/v", VALUE, "/f"]);
  }
}
