import { useEffect, useReducer } from "preact/hooks";
import type { Lang } from "@raidtech/protocol";

/**
 * Interface language. Raidtech Edge Hub owns the choice (tray menu or the hub panel on the Edge)
 * and sends it in "hello" / the ui "lang" event; the last one is kept so the UI starts in the
 * right language before the hub answers. English by default.
 */
const KEY = "raidtech:lang";

function saved(): Lang {
  try {
    return localStorage.getItem(KEY) === "fr" ? "fr" : "en";
  } catch {
    return "en";
  }
}

let lang: Lang = saved();
const listeners = new Set<() => void>();

export const getLang = () => lang;

export function setLang(next: Lang | undefined) {
  const l: Lang = next === "fr" ? "fr" : "en";
  if (l === lang) return;
  lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = l;
  listeners.forEach((fn) => fn());
}

/** The text in the current language: tr("Mute", "Micro coupé"). */
export const tr = (en: string, fr: string) => (lang === "fr" ? fr : en);

/** Locale for dates and numbers. */
export const locale = () => (lang === "fr" ? "fr-FR" : "en-US");

/** Re-renders when the language changes; returns it. */
export function useLang(): Lang {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump as () => void);
    return () => void listeners.delete(bump as () => void);
  }, []);
  return lang;
}

document.documentElement.lang = lang;
