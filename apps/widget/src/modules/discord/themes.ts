import type { DiscordState } from "@raidtech/protocol";
import * as hooks from "../../hooks.ts";
import { useSharedPref } from "../../hooks.ts";

/**
 * Looks of the Discord module. Each id matches a `.discord[data-theme="…"]` block in discord.css
 * (which only redefines the --dc-* colors); `swatch` is the preview shown in the settings
 * (background, card, accent).
 */
export const THEMES = [
  { id: "dark", label: "Dark", labelFr: "Sombre", swatch: ["#111214", "#2b2d31", "#5865f2"] },
  { id: "light", label: "Light", labelFr: "Clair", swatch: ["#dfe1e5", "#ffffff", "#5865f2"] },
  { id: "amoled", label: "AMOLED", labelFr: "AMOLED", swatch: ["#000000", "#0c0c0e", "#5865f2"] },
  { id: "sakura", label: "Sakura", labelFr: "Sakura", swatch: ["#130b12", "#2e1f2c", "#ff6fae"] },
  { id: "neon", label: "Neon", labelFr: "Néon", swatch: ["#07051a", "#161036", "#b14aff"] },
  { id: "ocean", label: "Ocean", labelFr: "Océan", swatch: ["#03101a", "#0d222f", "#0f9f91"] },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const useTheme = () => {
  const [v, set] = useSharedPref<ThemeId>("discord.theme", "dark");
  return [THEMES.some((t) => t.id === v) ? v : "dark", set] as const;
};
/** Background and glow follow the call: someone speaks, mic / sound cut, a call ringing. */
export const useReactive = () => useSharedPref("discord.reactive", true);
/** Entrance / transition animations (off: everything appears at once; useful if the Edge lags). */
export const useAnimations = () => useSharedPref("discord.animations", true);

// The hub's Lite mode (hubs before 0.13 have no useLite: treated as off).
const useLite: () => boolean = typeof hooks.useLite === "function" ? hooks.useLite : () => false;
/** Calm (no animations): Animations off in the settings, or the hub's Lite mode on. */
export const useCalm = () => {
  const [animations] = useAnimations();
  return useLite() || !animations;
};

/** Root classes of the reactive mode, from the call state. */
export function reactiveClasses(state: DiscordState) {
  const ch = state.channel;
  const c: string[] = ["reactive"];
  if (state.ringing) c.push("r-ringing");
  if (state.deaf) c.push("r-deaf");
  else if (state.mute) c.push("r-mute");
  if (ch?.users.some((u) => u.speaking && !u.mute && !u.deaf)) c.push("r-speaking");
  if (ch?.users.some((u) => u.self && u.speaking && !u.mute && !u.deaf)) c.push("r-self");
  if (ch) c.push("r-call");
  return c.join(" ");
}
