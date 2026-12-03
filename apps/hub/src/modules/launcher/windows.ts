/** Windows lookups for the launcher: Start menu apps and URI handlers. */
import { execFile } from "node:child_process";
import fs from "node:fs";
import { expandEnv, fileFromRegistryValue, type StartApp } from "./config.ts";

function run(file: string, args: string[], timeout = 20_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" }, (err, out, errOut) =>
      err ? reject(new Error(errOut || err.message)) : resolve(out),
    );
  });
}

/** Apps of the Start menu (name + AppUserModelID), like Windows' "All apps" list. */
export async function listStartApps(): Promise<StartApp[]> {
  if (process.platform !== "win32") return [];
  const script =
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; " +
    "@(Get-StartApps | ForEach-Object { @{ name = $_.Name; appId = $_.AppID } }) | ConvertTo-Json -Compress";
  const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
  const parsed = JSON.parse(out.replace(/^﻿/, "").trim() || "[]") as StartApp | StartApp[];
  return (Array.isArray(parsed) ? parsed : [parsed]).filter((a) => typeof a?.name === "string" && typeof a?.appId === "string");
}

/** The program registered for a URI scheme (discord -> …\Discord.exe), for its icon. */
export async function uriHandlerFile(scheme: string): Promise<string | undefined> {
  if (process.platform !== "win32" || !/^[a-z][a-z0-9+.-]*$/i.test(scheme)) return undefined;
  for (const key of [`HKCR\\${scheme}\\DefaultIcon`, `HKCR\\${scheme}\\shell\\open\\command`]) {
    try {
      const out = await run("reg.exe", ["query", key, "/ve"], 5000);
      const value = /REG_(?:EXPAND_)?SZ\s+(.+)$/m.exec(out)?.[1];
      const file = value && fileFromRegistryValue(expandEnv(value));
      if (file && fs.existsSync(file)) return file;
    } catch {
      /* key missing */
    }
  }
  return undefined;
}
