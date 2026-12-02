/** Pure helpers for the launcher config (unit-tested, no I/O). */

export interface LauncherEntry {
  id: string;
  label: string;
  /** Executable, file, folder, shortcut (.lnk) or URI (discord://, steam://open/main, ms-settings:…). %ENV% vars are expanded. */
  target: string;
  /** Command-line arguments (executables only). */
  args?: string[];
  /** Working directory (executables only). Defaults to the executable's folder. */
  cwd?: string;
  /** Icon source: .png, .ico, .exe, .lnk… Defaults to `target` when it is a file. */
  icon?: string;
  /** Tile accent color. */
  color?: string;
}

export interface LauncherConfig {
  items: LauncherEntry[];
}

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function parseConfig(raw: unknown): { items: LauncherEntry[]; warnings: string[] } {
  const warnings: string[] = [];
  const items: LauncherEntry[] = [];
  const list = raw && typeof raw === "object" ? (raw as { items?: unknown }).items : undefined;
  if (!Array.isArray(list)) return { items, warnings: ['config must be an object with an "items" array'] };

  const seen = new Set<string>();
  list.forEach((value, index) => {
    const v = (value ?? {}) as Record<string, unknown>;
    const where = `items[${index}]`;
    if (typeof v.id !== "string" || !ID_RE.test(v.id)) return warnings.push(`${where}: "id" must match ${ID_RE}`);
    if (seen.has(v.id)) return warnings.push(`${where}: duplicate id "${v.id}"`);
    if (typeof v.label !== "string" || !v.label.trim()) return warnings.push(`${where}: "label" is required`);
    if (typeof v.target !== "string" || !v.target.trim()) return warnings.push(`${where}: "target" is required`);
    if (v.args !== undefined && !(Array.isArray(v.args) && v.args.every((a) => typeof a === "string"))) {
      return warnings.push(`${where}: "args" must be an array of strings`);
    }
    for (const key of ["cwd", "icon", "color"] as const) {
      if (v[key] !== undefined && typeof v[key] !== "string") return warnings.push(`${where}: "${key}" must be a string`);
    }
    seen.add(v.id);
    items.push({
      id: v.id,
      label: v.label.trim(),
      target: v.target.trim(),
      args: v.args as string[] | undefined,
      cwd: v.cwd as string | undefined,
      icon: v.icon as string | undefined,
      color: v.color as string | undefined,
    });
  });
  return { items, warnings };
}

/** Expand %VAR% references using the given environment (case-insensitive like Windows). */
export function expandEnv(value: string, env: NodeJS.ProcessEnv = process.env): string {
  const lower = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return value.replace(/%([^%]+)%/g, (whole, name: string) => lower.get(name.toLowerCase()) ?? whole);
}

export type TargetKind = "uri" | "exe" | "file";

export function classifyTarget(target: string): TargetKind {
  // A drive letter ("C:\…") also looks like "scheme:", so require 2+ chars before the colon.
  if (/^[a-z][a-z0-9+.-]+:/i.test(target)) return "uri";
  if (/\.(exe|com|bat|cmd)$/i.test(target)) return "exe";
  return "file";
}

export function defaultConfig(): LauncherConfig {
  return {
    items: [
      { id: "explorer", label: "Explorateur", target: "%WINDIR%\\explorer.exe", color: "#f5c542" },
      { id: "discord", label: "Discord", target: "discord://", icon: "%LOCALAPPDATA%\\Discord\\app.ico", color: "#5865f2" },
      { id: "steam", label: "Steam", target: "steam://open/main", icon: "%ProgramFiles(x86)%\\Steam\\steam.exe", color: "#1b2838" },
      { id: "spotify", label: "Spotify", target: "spotify:", icon: "%APPDATA%\\Spotify\\Spotify.exe", color: "#1db954" },
      { id: "calc", label: "Calculatrice", target: "calculator:", color: "#6b7280" },
      { id: "settings", label: "Paramètres", target: "ms-settings:", color: "#0ea5e9" },
    ],
  };
}
