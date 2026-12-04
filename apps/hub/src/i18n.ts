/**
 * Interface language of Raidtech Edge Hub and of the widgets it serves: English by default,
 * French as an option (tray menu or the hub panel on the Edge). Saved in <dataDir>/settings.json.
 */
import fs from "node:fs";
import path from "node:path";
import type { Lang } from "@raidtech/protocol";

let lang: Lang = "en";
let file: string | undefined;
const listeners = new Set<(l: Lang) => void>();

export const getLang = () => lang;

/** The text in the current language: tr("Discord is not running", "Discord n'est pas lancé"). */
export const tr = (en: string, fr: string) => (lang === "fr" ? fr : en);

function readSettings(): Record<string, unknown> {
  if (!file) return {};
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Reads the saved language (call once at start). Without it, the hub stays in English (tests). */
export function loadLang(dataDir: string): Lang {
  file = path.join(dataDir, "settings.json");
  lang = readSettings().language === "fr" ? "fr" : "en";
  return lang;
}

/** Another value saved in settings.json (e.g. "edgeScreen"), or `fallback`. */
export function getSetting<T>(key: string, fallback: T): T {
  const v = readSettings()[key];
  return v === undefined ? fallback : (v as T);
}

/** Saves a value in settings.json, next to the language. */
export function saveSetting(key: string, value: unknown) {
  if (!file) return;
  try {
    fs.writeFileSync(file, JSON.stringify({ ...readSettings(), [key]: value }, null, 2) + "\n");
  } catch {
    /* the choice still applies until the hub restarts */
  }
}

/** Changes and saves the language; listeners are told (tray labels, widgets). */
export function setLang(next: Lang) {
  const l: Lang = next === "fr" ? "fr" : "en";
  if (l === lang) return;
  lang = l;
  if (file) {
    try {
      fs.writeFileSync(file, JSON.stringify({ ...readSettings(), language: l }, null, 2) + "\n");
    } catch {
      /* the choice still applies until the hub restarts */
    }
  }
  for (const fn of listeners) fn(l);
}

export function onLangChange(fn: (l: Lang) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
