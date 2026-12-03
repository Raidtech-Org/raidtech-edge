/** Pure helpers for the launcher config (unit-tested, no I/O). */

export interface LauncherEntry {
  id: string;
  label: string;
  /**
   * What to open: an executable, file, folder, shortcut (.lnk), URI (discord://, steam://open/main, ms-settings:…)
   * or an installed app as `shell:AppsFolder\<AppUserModelID>` (what the Edge adds). %ENV% vars are expanded.
   */
  target: string;
  /** Command-line arguments (executables only). */
  args?: string[];
  /** Working directory (executables only). Defaults to the executable's folder. */
  cwd?: string;
  /** Icon source: .png, .ico, .exe, .lnk… Defaults to the target, then to the app the URI opens. */
  icon?: string;
  /** Tile accent color. */
  color?: string;
  /** Shown in the favorites, before the other apps. */
  favorite?: boolean;
  /** Process name of the app's window (e.g. "Discord"), to bring it to the front when it was already open. */
  process?: string;
}

export interface LauncherConfig {
  items: LauncherEntry[];
}

/** An app of the Start menu (Get-StartApps). */
export interface StartApp {
  name: string;
  appId: string;
}

const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const APPS_FOLDER = "shell:AppsFolder\\";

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
    for (const key of ["cwd", "icon", "color", "process"] as const) {
      if (v[key] !== undefined && typeof v[key] !== "string") return warnings.push(`${where}: "${key}" must be a string`);
    }
    if (v.favorite !== undefined && typeof v.favorite !== "boolean") return warnings.push(`${where}: "favorite" must be true or false`);
    seen.add(v.id);
    const entry: LauncherEntry = { id: v.id, label: v.label.trim(), target: v.target.trim() };
    if (v.args) entry.args = v.args as string[];
    if (v.cwd) entry.cwd = v.cwd as string;
    if (v.icon) entry.icon = v.icon as string;
    if (v.color) entry.color = v.color as string;
    if (v.favorite) entry.favorite = true;
    if (v.process) entry.process = v.process as string;
    items.push(entry);
  });
  return { items, warnings };
}

/** Expand %VAR% references using the given environment (case-insensitive like Windows). */
export function expandEnv(value: string, env: NodeJS.ProcessEnv = process.env): string {
  const lower = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return value.replace(/%([^%]+)%/g, (whole, name: string) => lower.get(name.toLowerCase()) ?? whole);
}

export type TargetKind = "app" | "uri" | "exe" | "file";

export function classifyTarget(target: string): TargetKind {
  if (target.toLowerCase().startsWith(APPS_FOLDER.toLowerCase())) return "app";
  // A drive letter ("C:\…") also looks like "scheme:", so require 2+ chars before the colon.
  if (/^[a-z][a-z0-9+.-]+:/i.test(target)) return "uri";
  if (/\.(exe|com|bat|cmd)$/i.test(target)) return "exe";
  return "file";
}

/** The URI scheme of a target ("discord://" -> "discord"), if it is a URI. */
export function uriScheme(target: string): string | undefined {
  return classifyTarget(target) === "uri" ? /^([a-z][a-z0-9+.-]+):/i.exec(target)![1]!.toLowerCase() : undefined;
}

/**
 * The file in a registry icon or command value:
 *   "C:\…\Discord.exe",-1        -> C:\…\Discord.exe
 *   "C:\…\steam.exe" -- "%1"      -> C:\…\steam.exe
 *   C:\Tools\app.exe,0            -> C:\Tools\app.exe
 */
export function fileFromRegistryValue(value: string): string | undefined {
  const v = value.trim();
  const quoted = /^"([^"]+)"/.exec(v);
  if (quoted) return quoted[1];
  const plain = /^(.+?\.(?:exe|dll|ico|png))\b/i.exec(v);
  return plain?.[1];
}

/** Process names whose windows belong to this item (to bring it to the front when it was already open). */
export function processHints(entry: LauncherEntry): string[] {
  const hints = new Set<string>();
  if (entry.process) hints.add(entry.process.replace(/\.exe$/i, ""));
  const target = entry.target;
  const kind = classifyTarget(target);
  const exeName = (p: string) => /([^\\/]+)\.exe$/i.exec(p)?.[1];
  if (kind === "exe") {
    const n = exeName(target);
    if (n) hints.add(n);
  } else if (kind === "app") {
    const appId = target.slice(APPS_FOLDER.length);
    const n = exeName(appId);
    if (n) hints.add(n);
    // Desktop apps with their own id (com.squirrel.Discord.Discord): the last part is usually the process.
    else if (!appId.includes("!") && !appId.includes("\\") && appId.includes(".")) hints.add(appId.split(".").pop()!);
  }
  hints.delete("explorer"); // the shell: its windows are not the app's
  return [...hints];
}

/** Window classes of this item's windows, when the process alone cannot tell (File Explorer runs in the shell's process). */
export function windowClasses(entry: LauncherEntry): string[] {
  const t = entry.target.toLowerCase();
  const explorer = /(^|\\)explorer\.exe$/.test(t) || t === (APPS_FOLDER + "Microsoft.Windows.Explorer").toLowerCase();
  return explorer ? ["CabinetWClass"] : [];
}

/** Packaged (Store) apps: their windows carry this AppUserModelID. */
export function appUserModelId(entry: LauncherEntry): string | undefined {
  if (classifyTarget(entry.target) !== "app") return undefined;
  const appId = entry.target.slice(APPS_FOLDER.length);
  return appId.includes("\\") ? undefined : appId;
}

/** A new unique id from a label ("Adobe Photoshop 2026" -> "adobe-photoshop-2026"). */
export function makeId(label: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base =
    label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "app";
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

/**
 * Applies a new order and favorites (after a drag on the Edge). Unknown ids are ignored,
 * items missing from `order` keep their relative place at the end.
 */
export function arrange(entries: LauncherEntry[], order: { id: string; favorite: boolean }[]): LauncherEntry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out: LauncherEntry[] = [];
  for (const o of order) {
    const e = byId.get(o.id);
    if (!e) continue;
    byId.delete(o.id);
    out.push(withFavorite(e, o.favorite));
  }
  return [...out, ...byId.values()];
}

export function withFavorite(e: LauncherEntry, favorite: boolean): LauncherEntry {
  const copy = { ...e };
  if (favorite) copy.favorite = true;
  else delete copy.favorite;
  return copy;
}

/** Favorites first (each group keeping its order): how the Edge shows them. */
export function favoritesFirst<T extends { favorite?: boolean }>(items: T[]): T[] {
  return [...items.filter((i) => i.favorite), ...items.filter((i) => !i.favorite)];
}

/** Start menu entries worth offering: not web links, help files or uninstallers. */
export function usefulStartApps(apps: StartApp[]): StartApp[] {
  const seen = new Set<string>();
  return apps
    .filter((a) => a.name && a.appId)
    .filter((a) => !/^[a-z]+:\/\//i.test(a.appId) && !/\.(chm|txt|pdf|html?|url|ini|log)$/i.test(a.appId))
    .filter((a) => !/\b(uninstall|désinstaller|desinstaller)\b/i.test(a.name))
    .filter((a) => (seen.has(a.appId.toLowerCase()) ? false : (seen.add(a.appId.toLowerCase()), true)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** The Start menu app with this name, if exactly one (case and accents ignored). */
export function findStartApp(apps: StartApp[], name: string): StartApp | undefined {
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const n = norm(name);
  const hits = apps.filter((a) => norm(a.name) === n);
  return hits.length === 1 ? hits[0] : undefined;
}

const DEFAULT_APPS: { appId: RegExp; color?: string; process?: string }[] = [
  { appId: /^Microsoft\.Windows\.Explorer$/i, color: "#f5c542" },
  { appId: /^com\.squirrel\.Discord\.Discord$/i, color: "#5865f2", process: "Discord" },
  { appId: /\\Steam\\steam\.exe$/i, color: "#1b2838" },
  { appId: /spotify/i, color: "#1db954", process: "Spotify" },
  { appId: /^Microsoft\.WindowsCalculator_.*!App$/i, color: "#6b7280" },
  { appId: /^windows\.immersivecontrolpanel_/i, color: "#0ea5e9" },
];

/** First-run config: common apps found in the Start menu (localized names), else a static list. */
export function defaultConfig(startApps: StartApp[] = []): LauncherConfig {
  const items: LauncherEntry[] = [];
  for (const d of DEFAULT_APPS) {
    const app = startApps.find((a) => d.appId.test(a.appId));
    if (!app) continue;
    const entry: LauncherEntry = { id: makeId(app.name, items.map((i) => i.id)), label: app.name, target: APPS_FOLDER + app.appId };
    if (d.color) entry.color = d.color;
    if (d.process) entry.process = d.process;
    items.push(entry);
  }
  if (items.length) return { items };
  return {
    items: [
      { id: "explorer", label: "File Explorer", target: "%WINDIR%\\explorer.exe", color: "#f5c542" },
      { id: "discord", label: "Discord", target: "discord://", color: "#5865f2", process: "Discord" },
      { id: "steam", label: "Steam", target: "steam://open/main", color: "#1b2838" },
      { id: "spotify", label: "Spotify", target: "spotify:", color: "#1db954", process: "Spotify" },
      { id: "calc", label: "Calculator", target: "calculator:", color: "#6b7280" },
      { id: "settings", label: "Settings", target: "ms-settings:", color: "#0ea5e9" },
    ],
  };
}
