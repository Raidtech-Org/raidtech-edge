/** Bridge with the iCUE widget runtime (settings panel → CSS variables). */

interface Settings {
  textColor?: string;
  accentColor?: string;
  backgroundColor?: string;
}

declare global {
  interface Window {
    raidtechApplySettings: (settings?: Settings) => void;
    // Injected by iCUE as globals, one per x-icue-property.
    textColor?: string;
    accentColor?: string;
    backgroundColor?: string;
    iCUE?: { isPreview?: boolean; iCUELanguage?: string };
    /** Last settings received by the loader before this bundle was loaded. */
    __raidtechSettings?: Settings;
  }
}

const COLOR_RE = /^#[0-9a-f]{3,8}$|^rgba?\(/i;

export function applySettings(settings: Settings = window.__raidtechSettings ?? {}) {
  const pick = (key: keyof Settings) => {
    const v = settings[key] ?? window[key];
    return typeof v === "string" && COLOR_RE.test(v) ? v : undefined;
  };
  const style = document.documentElement.style;
  const text = pick("textColor");
  const accent = pick("accentColor");
  const bg = pick("backgroundColor");
  if (text) style.setProperty("--text", text);
  if (accent) style.setProperty("--accent", accent);
  if (bg) style.setProperty("--bg", bg);
}

export function isPreview() {
  return Boolean(window.iCUE?.isPreview);
}

window.raidtechApplySettings = applySettings;
