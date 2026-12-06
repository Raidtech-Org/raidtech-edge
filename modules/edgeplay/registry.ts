import { execFile } from "node:child_process";

/** One registry key: its name under the root it was listed from, and its values as strings. */
export interface RegKey {
  root: string;
  key: string;
  values: Record<string, string>;
}

/** Where the other launchers keep their installs (read only, the subkeys of each). */
export const REG_ROOTS = [
  "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs",
  "HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games",
  "HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games",
] as const;

export const UNINSTALL_ROOTS: readonly string[] = REG_ROOTS.slice(0, 3);

/** Read with every level below (HoYoPlay: HYP\1_0\hk4e_global); `key` is then the path under the root. */
export const REG_TREES = ["HKCU:\\Software\\Cognosphere\\HYP", "HKCU:\\Software\\miHoYo\\HYP"] as const;

/** JSON from the PowerShell below; anything unexpected is skipped. */
export function parseRegJson(text: string): RegKey[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, "").trim() || "[]");
  } catch {
    return [];
  }
  const list = Array.isArray(raw) ? raw : [raw];
  const out: RegKey[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { root, key, values } = item as Record<string, unknown>;
    if (typeof root !== "string" || typeof key !== "string" || !values || typeof values !== "object") continue;
    const v: Record<string, string> = {};
    for (const [name, value] of Object.entries(values as Record<string, unknown>)) {
      if (typeof value === "string") v[name] = value;
      else if (typeof value === "number") v[name] = String(value);
    }
    out.push({ root, key, values: v });
  }
  return out;
}

// The roots are our own constants: nothing from outside goes into the script.
const SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$out = foreach ($root in @(${REG_ROOTS.map((r) => `'${r}'`).join(",")})) {
  if (-not (Test-Path $root)) { continue }
  foreach ($k in Get-ChildItem $root -ErrorAction SilentlyContinue) {
    $v = @{}
    foreach ($n in $k.GetValueNames()) { if ($n) { $v[$n] = [string]$k.GetValue($n) } }
    [pscustomobject]@{ root = $root; key = $k.PSChildName; values = $v }
  }
}
$out = @($out) + @(foreach ($root in @(${REG_TREES.map((r) => `'${r}'`).join(",")})) {
  if (-not (Test-Path $root)) { continue }
  $base = (Get-Item $root).Name.Length + 1
  foreach ($k in Get-ChildItem $root -Recurse -ErrorAction SilentlyContinue) {
    $v = @{}
    foreach ($n in $k.GetValueNames()) { if ($n) { $v[$n] = [string]$k.GetValue($n) } }
    if ($v.Count) { [pscustomobject]@{ root = $root; key = $k.Name.Substring($base); values = $v } }
  }
})
ConvertTo-Json -InputObject @($out) -Depth 3 -Compress
`;

/** Every subkey of REG_ROOTS, in one PowerShell (reg.exe mangles names like "Battlefield™"). Empty off Windows. */
export function readRegistry(): Promise<RegKey[]> {
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT],
      { windowsHide: true, timeout: 20_000, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" },
      (err, stdout) => (err ? reject(err) : resolve(parseRegJson(stdout))),
    );
  });
}
