// Xbox app / Microsoft Store games: the current user's Store packages that carry a MicrosoftGame.config (every PC
// Game Pass / GDK game does; plain apps do not). Read only, in one PowerShell per scan.
import { execFile } from "node:child_process";
import type { AppxGame } from "./launchers.ts";

const SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$out = foreach ($p in Get-AppxPackage -ErrorAction SilentlyContinue) {
  if ($p.IsFramework -or $p.IsResourcePackage -or $p.SignatureKind -ne 'Store' -or -not $p.InstallLocation) { continue }
  $cfg = Join-Path $p.InstallLocation 'MicrosoftGame.config'
  # Minecraft's launcher and Bedrock edition are Store packages without a game config.
  $extra = @{ 'Microsoft.4297127D64EC6' = 'Minecraft Launcher'; 'Microsoft.MinecraftUWP' = 'Minecraft for Windows' }
  if (-not (Test-Path -LiteralPath $cfg) -and -not $extra.ContainsKey($p.Name)) { continue }
  $app = $null; $name = $extra[$p.Name]
  try { $m = [xml](Get-Content -LiteralPath (Join-Path $p.InstallLocation 'AppxManifest.xml') -Raw); $app = @($m.Package.Applications.Application)[0].Id } catch {}
  if (-not $name) { try { $g = [xml](Get-Content -LiteralPath $cfg -Raw); $name = $g.Game.ShellVisuals.DefaultDisplayName } catch {} }
  [pscustomobject]@{ pfn = $p.PackageFamilyName; dir = $p.InstallLocation; app = [string]$app; name = [string]$name; pkg = $p.Name }
}
ConvertTo-Json -InputObject @($out) -Compress
`;

/** The JSON above; anything unexpected is skipped. */
export function parseAppxJson(text: string): AppxGame[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, "").trim() || "[]");
  } catch {
    return [];
  }
  const list = Array.isArray(raw) ? raw : [raw];
  const out: AppxGame[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (typeof o.pfn !== "string" || typeof o.dir !== "string") continue;
    const s = (v: unknown) => (typeof v === "string" && v ? v : null);
    out.push({ pfn: o.pfn, dir: o.dir, app: s(o.app), name: s(o.name), pkg: s(o.pkg) });
  }
  return out;
}

/** The Store games installed for this user. Empty off Windows. */
export function readAppx(): Promise<AppxGame[]> {
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT],
      { windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" },
      (err, stdout) => (err ? reject(err) : resolve(parseAppxJson(stdout))),
    );
  });
}
